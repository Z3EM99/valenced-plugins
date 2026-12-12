import { Component, useEffect, useMemo, useRef, useState } from 'react'
import {
	Alert,
	PanResponder,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from 'react-native'
import { idsOf, labelOf, type Section } from './layout'
import { paletteFor, paletteKey, type Palette } from './theme'

const HEADER_H = 44
const ROW_H = 58
const GAP = 10


type DragKind = 'group' | 'row'

interface Drag {
	kind: DragKind
	sectionIndex: number
	rowIndex: number
	/** Where inside the dragged item the finger grabbed it, in px from its top. */
	grabOffset: number
	/** Current finger position inside the list content. */
	fingerY: number
	/** Slot the item would land in. */
	target: number
}

interface Props {
	sections: Section[]
	titleOf: (id: string) => string
	/** Groups the plugin must not remove (Valenced's own). */
	locked?: (label: string) => boolean
	/** Which palette to draw in. */
	theme?: string
	/** Saves the order and the removals that are on screen. One write, one place. */
	onDone: (
		order: string[],
		rows: Record<string, string[]>,
		hidden: { groups: string[]; rows: { group: string; id: string }[] },
	) => void
	onDeleteGroup: (label: string) => void
	onDeleteRow: (label: string, id: string) => void
	/** What is already removed, so it can say so in place instead of vanishing. */
	removedGroups?: string[]
	removedRows?: { group: string; id: string }[]
	/** Brings a removed group, or one row of it, back. */
	onRestoreGroup?: (label: string) => void
	onRestoreRow?: (label: string, id: string) => void
	/** A row of a removed group cannot come back on its own. */
	onRestoreBlocked?: () => void
	/** One short line shown above the list. */
	notice?: string
	/** Opens this plugin's settings from inside the editor. */
	onOpenSettings?: () => void
	/** Leaves the editor. */
	onBack?: () => void
	/** Lets the route put Save and the back arrow in the screen header. */
	onActions?: (
		actions: {
			save: () => void
			back: () => void
			isDirty: () => boolean
		} | null,
	) => void
	/** The route draws Save and back in the header, so this screen draws no bar. */
	hideBar?: boolean
}

interface Spans {
	groups: { top: number; bottom: number; height: number }[]
	rows: number[][]
	total: number
}

/** Vertical layout of the list, from the fixed heights we draw with. */
function measure(
	sections: Section[],
	isHidden?: (section: Section, rowIndex: number) => boolean,
): Spans {
	const groups: Spans['groups'] = []
	const rows: number[][] = []
	const hide = (section: Section, rowIndex: number) =>
		isHidden ? isHidden(section, rowIndex) : false
	let y = 0

	for (const section of sections) {
		const top = y
		const groupHidden = hide(section, -1)
		if (!groupHidden) y += HEADER_H
		const tops: number[] = []
		for (let i = 0; i < idsOf(section).length; i++) {
			tops.push(y)
			if (!groupHidden && !hide(section, i)) y += ROW_H
		}
		groups.push({ top, bottom: y, height: y - top })
		rows.push(tops)
		if (!groupHidden) y += GAP
	}

	return { groups, rows, total: y }
}

function groupAt(spans: Spans, y: number): number {
	for (let i = 0; i < spans.groups.length; i++) {
		if (y < spans.groups[i].bottom) return i
	}
	return Math.max(0, spans.groups.length - 1)
}

function rowAt(spans: Spans, sectionIndex: number, y: number): number {
	const tops = spans.rows[sectionIndex] ?? []
	if (tops.length === 0) return 0
	for (let i = 0; i < tops.length; i++) {
		if (y < tops[i] + ROW_H) return i
	}
	return tops.length - 1
}

interface BoundaryState {
	failed: string | null
}

/**
 * Keeps a mistake in the edit list from crashing the whole client: React
 * unmounts this subtree and the screen says what happened instead.
 */
export class EditBoundary extends Component<
	{ children?: unknown; palette: Palette },
	BoundaryState
> {
	state: BoundaryState = { failed: null }

	static getDerivedStateFromError(error: unknown): BoundaryState {
		return { failed: String(error) }
	}

	render() {
		const C = this.props.palette
		const styles = makeStyles(C)

		if (this.state.failed) {
			return (
				<View style={styles.screen}>
					<View style={styles.hint}>
						<Text style={styles.hintText}>
							The edit list could not be drawn. Turn edit mode off in the plugin
							and try again.
						</Text>
						<Text style={[styles.hintText, { marginTop: 8, color: C.dim }]}>
							{this.state.failed}
						</Text>
					</View>
				</View>
			)
		}
		return this.props.children as never
	}
}

/**
 * Merges Discord's current list into the order on screen, keeping that order.
 * Rows that disappeared go, rows that appeared land at the end of their group.
 */
function reconcile(previous: Section[], incoming: Section[]): Section[] {
	if (previous.length === 0) return incoming

	const remaining = new Map(incoming.map(section => [labelOf(section), section]))
	const out: Section[] = []

	for (const section of previous) {
		const label = labelOf(section)
		const source = remaining.get(label)
		if (!source) continue

		remaining.delete(label)

		const allowed = new Set(idsOf(source))
		const kept = idsOf(section).filter(id => allowed.has(id))
		const added = idsOf(source).filter(id => !kept.includes(id))

		out.push({ ...source, settings: [...kept, ...added] })
	}

	for (const section of remaining.values()) out.push(section)

	return out
}

export default function EditScreen(props: Props) {
	const { sections: incoming, titleOf } = props
	const C = paletteFor(props.theme)
	const styles = useMemo(() => makeStyles(C), [paletteKey(C)])

	const [sections, setSections] = useState<Section[]>(incoming)
	const [drag, setDrag] = useState<Drag | null>(null)
	const [saved, setSaved] = useState<string | null>(null)
	const [dirty, setDirty] = useState(false)
	const [hidden, setHidden] = useState(() => ({
		groups: [...(props.removedGroups ?? [])],
		rows: [...(props.removedRows ?? [])],
	}))
	const leaving = useRef(false)
	const [ask, setAsk] = useState<
		| { kind: 'leave' }
		| { kind: 'group'; label: string }
		| { kind: 'row'; label: string; id: string }
		| null
	>(null)

	// The order on screen survives anything Discord or the plugin changes under
	// it: removed rows drop out, new ones land at the end, everything else keeps
	// the place he put it.
	const signature = incoming
		.map(section => `${labelOf(section)}:${idsOf(section).join(',')}`)
		.join('|')
	useEffect(() => {
		setSections(previous => reconcile(previous, incoming))
	}, [signature])

	const sectionsRef = useRef(sections)
	sectionsRef.current = sections
	const dragRef = useRef<Drag | null>(null)
	dragRef.current = drag

	const scroller = useRef<ScrollView | null>(null)
	const listTop = useRef(0)
	const scrollY = useRef(0)
	const pressY = useRef(0)
	const armed = useRef(false)
	const candidate = useRef<{
		kind: 'group' | 'row'
		sectionIndex: number
		rowIndex: number
		pageY: number
		top: number
	} | null>(null)
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

	const measureTop = () => {
		const node = scroller.current as unknown as {
			measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void
		}
		try {
			node?.measureInWindow?.((_x, y) => {
				listTop.current = y
			})
		} catch {}
	}

	const disarm = () => {
		if (timer.current) clearTimeout(timer.current)
		timer.current = null
		armed.current = false
		candidate.current = null
	}

	/**
	 * Starts a drag on the row or header that was actually pressed. The touch
	 * position is never mapped back to a row: the pressed view says which one it
	 * is, so a drawn row and its touch area cannot drift apart.
	 */
	const beginFromCandidate = () => {
		const found = candidate.current
		if (!found) return

		const next: Drag =
			found.kind === 'group'
				? {
						kind: 'group',
						sectionIndex: found.sectionIndex,
						rowIndex: -1,
						grabOffset: 0,
						fingerY: found.top,
						target: found.sectionIndex,
					}
				: {
						kind: 'row',
						sectionIndex: found.sectionIndex,
						rowIndex: found.rowIndex,
						grabOffset: 0,
						fingerY: found.top,
						target: found.rowIndex,
					}

		// Set the ref first: the move events for this gesture arrive before React
		// has re-rendered, and they read the ref.
		dragRef.current = next
		setDrag(next)
	}

	const arm = (
		kind: 'group' | 'row',
		sectionIndex: number,
		rowIndex: number,
		pageY: number,
		top: number,
	) => {
		disarm()
		candidate.current = { kind, sectionIndex, rowIndex, pageY, top }
		timer.current = setTimeout(() => {
			armed.current = true
		}, 260)
	}

	const update = (contentY: number) => {
		const current = dragRef.current
		if (!current) return
		const spans = measure(sectionsRef.current)
		const target =
			current.kind === 'group'
				? groupAt(spans, contentY)
				: rowAt(spans, current.sectionIndex, contentY)
		const next = { ...current, fingerY: contentY, target }
		dragRef.current = next
		setDrag(next)
	}

	const commit = () => {
		const current = dragRef.current
		dragRef.current = null
		setDrag(null)
		if (!current) return

		const list = sectionsRef.current

		if (current.kind === 'group') {
			if (current.target === current.sectionIndex) return
			const next = [...list]
			const [moved] = next.splice(current.sectionIndex, 1)
			next.splice(current.target, 0, moved)
			setSections(next)
			setDirty(true)
			setSaved('Moved. Press Save to keep it.')
			return
		}

		const section = list[current.sectionIndex]
		if (!section) return
		const ids = idsOf(section)
		if (current.target === current.rowIndex) return
		const nextIds = [...ids]
		const [moved] = nextIds.splice(current.rowIndex, 1)
		nextIds.splice(Math.max(0, Math.min(nextIds.length, current.target)), 0, moved)
		const next = list.map((item, index) =>
			index === current.sectionIndex ? { ...item, settings: nextIds } : item,
		)
		setSections(next)
		setDirty(true)
		setSaved('Moved. Press Save to keep it.')
	}

	const finish = () => {
		leaving.current = true
		const list = sectionsRef.current
		const rows: Record<string, string[]> = {}
		for (const section of list) {
			const label = labelOf(section)
			if (label) rows[label] = idsOf(section)
		}
		setDirty(false)
		props.onDone(
			list.map(section => labelOf(section)),
			rows,
			{ groups: [...hidden.groups], rows: [...hidden.rows] },
		)
	}

	const pan = useRef(
		PanResponder.create({
			onStartShouldSetPanResponder: () => false,
			onMoveShouldSetPanResponder: () => armed.current && candidate.current !== null,
			onPanResponderGrant: () => {
				beginFromCandidate()
			},
			onPanResponderMove: (_event, gesture) => {
				const found = candidate.current
				if (!found) return
				update(found.top + (gesture.moveY - found.pageY))
			},
			onPanResponderRelease: () => {
				disarm()
				commit()
			},
			onPanResponderTerminate: () => {
				disarm()
				dragRef.current = null
				setDrag(null)
			},
		}),
	).current

	const confirmGroup = (label: string) => setAsk({ kind: 'group', label })
	const confirmRow = (label: string, id: string) => setAsk({ kind: 'row', label, id })

	const dropGroup = (label: string) => {
		setDirty(true)
		setHidden(previous => ({
			groups: previous.groups.includes(label)
				? previous.groups
				: [...previous.groups, label],
			rows: previous.rows,
		}))
	}

	const dropRow = (label: string, id: string) => {
		setDirty(true)
		setHidden(previous => ({
			groups: previous.groups,
			rows: [
				...previous.rows.filter(row => !(row.group === label && row.id === id)),
				{ group: label, id },
			],
		}))
	}

	const bringGroup = (label: string) => {
		setDirty(true)
		setHidden(previous => ({
			groups: previous.groups.filter(item => item !== label),
			rows: previous.rows.filter(row => row.group !== label),
		}))
	}

	const bringRow = (label: string, id: string) => {
		setDirty(true)
		const insideGoneGroup = hidden.groups.includes(label)
		setHidden(previous =>
			insideGoneGroup
				? {
						groups: previous.groups.filter(item => item !== label),
						rows: previous.rows.filter(row => row.group !== label),
					}
				: {
						groups: previous.groups,
						rows: previous.rows.filter(
							row => !(row.group === label && row.id === id),
						),
					},
		)
	}

	const leave = () => {
		if (dirty) {
			setAsk({ kind: 'leave' })
			return
		}
		props.onBack?.()
	}

	const actionsRef = useRef({ save: finish, back: leave, dirty })
	actionsRef.current = { save: finish, back: leave, dirty }
	const isDirty = () => !leaving.current && actionsRef.current.dirty
	useEffect(() => {
		props.onActions?.({
			save: () => actionsRef.current.save(),
			back: () => actionsRef.current.back(),
			isDirty,
		})
		return () => props.onActions?.(null)
	}, [])

	const spans = measure(sections)
	const dragging = drag !== null

	return (
		<View style={styles.screen}>
			{props.hideBar ? null : (
			<View style={styles.bar}>
				<Pressable onPress={leave} hitSlop={12} style={styles.backButton}>
					<Text style={styles.barButtonText}>‹</Text>
				</Pressable>
				<Text style={styles.barTitle} numberOfLines={1}>
					Settings Layout
				</Text>
				<Pressable onPress={finish} hitSlop={12} style={styles.saveButton}>
					<Text style={styles.saveText}>Save</Text>
				</Pressable>
				<View style={styles.barSpacer} />
				{props.onOpenSettings ? (
					<Pressable
						onPress={props.onOpenSettings}
						hitSlop={12}
						style={styles.gearButton}
					>
						<Text style={styles.gear}>⚙</Text>
					</Pressable>
				) : null}
			</View>
			)}

			<View style={styles.pill}>
				<Text style={styles.pillText}>Hold to move · drag · Save keeps it</Text>
			</View>



			{props.notice ? (
				<View style={styles.notice}>
					<Text style={styles.noticeText}>{props.notice}</Text>
				</View>
			) : null}

			{saved ? (
				<View style={styles.notice}>
					<Text style={styles.noticeText}>{saved}</Text>
				</View>
			) : null}

			{sections.length === 0 ? (
				<View style={styles.emptyBox}>
					<Text style={styles.emptyTitle}>
						Discord’s Settings has to be opened once first
					</Text>
					<Text style={styles.emptyBody}>
						This page can only change the list after Discord has built it at
						least once. Open Settings, come back here, then press Edit layout.
						It is a limit of the app, not a bug in this plugin.
					</Text>
				</View>
			) : null}

			<ScrollView
				ref={scroller}
				onLayout={measureTop}
				scrollEnabled={!dragging}
				onScroll={event => {
					scrollY.current = event.nativeEvent.contentOffset.y
				}}
				scrollEventThrottle={16}
				contentContainerStyle={styles.content}
			>
				<View
					onTouchEnd={disarm}
					onTouchCancel={disarm}
					{...pan.panHandlers}
					style={{ height: Math.max(spans.total, 1) }}
				>
					{sections.map((section, sectionIndex) => {
						const label = labelOf(section)
						const ids = idsOf(section)
						const groupDrag =
							drag?.kind === 'group' && drag.sectionIndex === sectionIndex
						const groupSpan = spans.groups[sectionIndex]
						const gone = hidden.groups.includes(label)

						return (
							<View key={`${label}-${sectionIndex}`}>
								<View style={[styles.group, groupDrag && styles.hidden]}>
									{gone ? (
										<Pressable
											onPress={() => bringGroup(label)}
											onPressIn={disarm}
											hitSlop={6}
											style={styles.restoreArea}
										>
											<Text
												style={[styles.groupLabel, styles.goneText]}
												numberOfLines={1}
											>
												{label || 'Settings'}
											</Text>
											<Text style={styles.restoreHint} numberOfLines={1}>
												Tap To Restore
											</Text>
										</Pressable>
									) : (
										<View
											onTouchStart={event =>
												arm('group', sectionIndex, -1, event.nativeEvent.pageY, groupSpan?.top ?? 0)
											}
											style={styles.grabArea}
										>
											<Text style={styles.groupLabel} numberOfLines={1}>
												{label || 'Settings'}
											</Text>
										</View>
									)}
									{gone ? (
										<Text style={styles.goneLabel} numberOfLines={1}>
											Removed
										</Text>
									) : props.locked?.(label) ? (
										<Text style={styles.kept}>kept</Text>
									) : (
										<Pressable
											hitSlop={10}
											onPressIn={disarm}
											onPress={() => confirmGroup(label)}
											style={styles.trash}
										>
											<Text style={styles.trashText}>✕</Text>
										</Pressable>
									)}
								</View>

								{ids.map((id, rowIndex) => {
									const rowGone =
										gone ||
										hidden.rows.some(row => row.group === label && row.id === id)
									const rowDrag =
										drag?.kind === 'row' &&
										drag.sectionIndex === sectionIndex &&
										drag.rowIndex === rowIndex
									return (
										<View
											key={`${id}-${rowIndex}`}
											style={[styles.row, rowDrag && styles.hidden]}
										>
											{rowGone ? (
												<Pressable
													onPress={() => bringRow(label, id)}
													onPressIn={disarm}
													hitSlop={6}
													style={styles.restoreArea}
												>
													<Text
														style={[styles.rowText, styles.goneText]}
														numberOfLines={1}
													>
														{titleOf(id)}
													</Text>
													<Text style={styles.restoreHint} numberOfLines={1}>
														Tap To Restore
													</Text>
												</Pressable>
											) : (
												<View
													onTouchStart={event =>
														arm(
															'row',
															sectionIndex,
															rowIndex,
															event.nativeEvent.pageY,
															spans.rows[sectionIndex]?.[rowIndex] ??
																(spans.groups[sectionIndex]?.top ?? 0) + HEADER_H,
														)
													}
													style={styles.grabArea}
												>
													<Text style={styles.rowText} numberOfLines={1}>
														{titleOf(id)}
													</Text>
												</View>
											)}
											{props.locked?.(label) ? null : rowGone ? (
												<Text style={styles.goneLabel} numberOfLines={1}>
													Removed
												</Text>
											) : (
												<Pressable
													hitSlop={10}
													onPressIn={disarm}
													onPress={() => confirmRow(label, id)}
													style={styles.trash}
												>
													<Text style={styles.trashText}>✕</Text>
												</Pressable>
											)}
										</View>
									)
								})}
								<View style={{ height: GAP }} />
							</View>
						)
					})}

					{drag?.kind === 'group' ? (
						<View
							pointerEvents="none"
							style={[
								styles.slot,
								{
									position: 'absolute',
									left: 0,
									right: 0,
									top: spans.groups[drag.target]?.top ?? 0,
									height: spans.groups[drag.sectionIndex]?.height ?? HEADER_H,
								},
							]}
						/>
					) : null}

					{drag?.kind === 'row' ? (
						<View
							pointerEvents="none"
							style={[
								styles.slot,
								{
									position: 'absolute',
									left: 0,
									right: 0,
									top:
										(spans.rows[drag.sectionIndex]?.[drag.target] ??
											spans.groups[drag.sectionIndex]?.top ??
											0) + 1,
									height: ROW_H,
								},
							]}
						/>
					) : null}

					{drag ? (
						<View
							pointerEvents="none"
							style={[
								styles.lifted,
								{
									position: 'absolute',
									left: 0,
									right: 0,
									top: Math.max(0, drag.fingerY - drag.grabOffset),
									height: drag.kind === 'group' ? spans.groups[drag.sectionIndex]?.height : ROW_H,
								},
							]}
						>
							{drag.kind === 'group' ? (
								<View>
									<View style={styles.group}>
										<Text style={styles.groupLabel} numberOfLines={1}>
											{labelOf(sections[drag.sectionIndex]) || 'Settings'}
										</Text>
									</View>
									{idsOf(sections[drag.sectionIndex]).map((id, index) => (
										<View key={`${id}-${index}`} style={styles.row}>
											<Text style={styles.rowText} numberOfLines={1}>
												{titleOf(id)}
											</Text>
										</View>
									))}
								</View>
							) : (
								<View style={styles.row}>
									<Text style={styles.rowText} numberOfLines={1}>
										{titleOf(
											idsOf(sections[drag.sectionIndex])[drag.rowIndex] ?? '',
										)}
									</Text>
								</View>
							)}
						</View>
					) : null}
				</View>
			</ScrollView>

			{ask ? (
				<View style={styles.scrim}>
					<View style={styles.dialog}>
						{ask.kind === 'leave' ? (
							<>
								<Text style={styles.dialogTitle}>
									Are you sure you want to save?
								</Text>
								<Text style={styles.dialogBody}>
									You changed what Settings shows but have not pressed Save.
								</Text>
								<View style={styles.dialogStack}>
									<Pressable
										style={styles.dialogGo}
										onPress={() => {
											setAsk(null)
											finish()
										}}
									>
										<Text style={styles.dialogGoText}>Leave and save</Text>
									</Pressable>
									<Pressable
										style={styles.dialogCancel}
										onPress={() => {
											leaving.current = true
											setAsk(null)
											setDirty(false)
											props.onBack?.()
										}}
									>
										<Text style={styles.dialogCancelText}>
											Leave without saving
										</Text>
									</Pressable>
									<Pressable
										style={styles.dialogCancel}
										onPress={() => setAsk(null)}
									>
										<Text style={styles.dialogCancelText}>
											Back to editing
										</Text>
									</Pressable>
								</View>
							</>
						) : (
							<>
								<Text style={styles.dialogTitle}>
									{ask.kind === 'group'
										? `Remove "${ask.label}" from Settings?`
										: `Remove "${titleOf(ask.id)}" from Settings?`}
								</Text>
								<Text style={styles.dialogBody}>
									It is hidden from your Settings list. Nothing is uninstalled
									and your account is not touched. You can bring it back from
									Deleted items in the plugin.
								</Text>
								<View style={styles.dialogActions}>
									<Pressable
										style={styles.dialogCancel}
										onPress={() => setAsk(null)}
									>
										<Text style={styles.dialogCancelText}>Cancel</Text>
									</Pressable>
									<Pressable
										style={styles.dialogGo}
										onPress={() => {
											const pending = ask
											setAsk(null)
											if (pending.kind === 'group')
												dropGroup(pending.label)
											else if (pending.kind === 'row')
												dropRow(pending.label, pending.id)
										}}
									>
										<Text style={styles.dialogGoText}>Remove</Text>
									</Pressable>
								</View>
							</>
						)}
					</View>
				</View>
			) : null}
		</View>
	)
}

const makeStyles = (C: Palette) =>
	StyleSheet.create({
	screen: { flex: 1, backgroundColor: C.bg },
	bar: {
		height: 50,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: C.line,
	},
	backButton: { paddingRight: 10, paddingVertical: 4 },
	saveGap: { width: 10 },
	gearButton: { paddingLeft: 8, paddingVertical: 4 },
	barSpacer: { flex: 1 },
	saveButton: { paddingLeft: 12, paddingVertical: 4 },
	gear: { color: C.text, fontSize: 20 },
	saveText: { color: C.blue, fontSize: 15, fontWeight: '700' },
	scrim: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		bottom: 0,
		backgroundColor: 'rgba(0,0,0,0.55)',
		alignItems: 'center',
		justifyContent: 'center',
		padding: 24,
		zIndex: 20,
		elevation: 24,
	},
	dialog: {
		width: '100%',
		backgroundColor: C.card,
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: C.line,
		padding: 16,
	},
	confirmBox: { padding: 20, paddingTop: 28 },
	dialogTitle: { color: C.text, fontSize: 16, fontWeight: '700' },
	dialogBody: { color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 8 },
	dialogStack: { marginTop: 16, gap: 8 },
	dialogActions: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		gap: 10,
		marginTop: 16,
	},
	dialogCancel: {
		paddingHorizontal: 14,
		paddingVertical: 9,
		borderRadius: 9,
		backgroundColor: C.header,
	},
	dialogCancelText: { color: C.text, fontSize: 14, fontWeight: '600' },
	dialogGo: {
		paddingHorizontal: 14,
		paddingVertical: 9,
		borderRadius: 9,
		backgroundColor: C.red,
	},
	dialogGoText: { color: '#fff', fontSize: 14, fontWeight: '700' },
	barButtonText: { color: C.blue, fontSize: 28, fontWeight: '600', lineHeight: 30 },
	barTitle: { color: C.text, fontSize: 17, fontWeight: '700', flexShrink: 1 },
	hint: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
	hintText: { color: C.muted, fontSize: 13 },
	notice: {
		marginHorizontal: 16,
		marginTop: 8,
		marginBottom: 4,
		paddingVertical: 10,
		paddingHorizontal: 12,
		borderRadius: 10,
		backgroundColor: 'rgba(35,165,90,0.14)',
		borderWidth: 1,
		borderColor: C.green,
	},
	noticeText: { color: '#d7f5e3', fontSize: 13, fontWeight: '600' },
	content: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 60 },
	group: {
		height: HEADER_H,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		backgroundColor: C.header,
		borderTopLeftRadius: 10,
		borderTopRightRadius: 10,
		paddingHorizontal: 12,
	},
	groupLabel: {
		color: C.muted,
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 1,
		textTransform: 'uppercase',
		flex: 1,
	},
	row: {
		height: ROW_H,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		backgroundColor: C.card,
		paddingHorizontal: 12,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: C.line,
	},
	rowText: { color: C.text, fontSize: 15, flex: 1 },
	pill: {
		alignSelf: 'center',
		marginTop: 6,
		backgroundColor: C.blue,
		borderRadius: 999,
		paddingHorizontal: 14,
		paddingVertical: 6,
		marginBottom: 10,
	},
	pillText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
	emptyBox: { padding: 20 },
	emptyTitle: { color: C.text, fontSize: 16, fontWeight: '700' },
	emptyBody: { color: C.muted, fontSize: 13, marginTop: 8, lineHeight: 19 },
	kept: {
		color: C.dim,
		fontSize: 12,
		fontWeight: '600',
		paddingHorizontal: 4,
	},
	gone: { color: C.dim, fontSize: 12, fontWeight: '700' },
	restoreArea: { flex: 1, flexDirection: 'row', alignItems: 'center' },
	grabArea: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		alignSelf: 'stretch',
	},
	restoreHint: {
		flex: 1,
		textAlign: 'center',
		color: C.muted,
		fontSize: 13,
		paddingHorizontal: 6,
	},
	goneLabel: {
		width: 84,
		flexShrink: 0,
		textAlign: 'right',
		color: C.text,
		fontSize: 13,
		paddingLeft: 6,
	},
	goneText: { color: C.dim },
	trash: {
		width: 28,
		height: 28,
		alignItems: 'center',
		justifyContent: 'center',
		marginLeft: 8,
	},
	trashText: { color: C.red, fontSize: 16, fontWeight: '700' },
	hidden: { opacity: 0.15 },
	slot: {
		borderWidth: 2,
		borderStyle: 'dashed',
		borderColor: C.blue,
		borderRadius: 10,
		backgroundColor: 'rgba(88,101,242,0.12)',
	},
	lifted: {
		borderRadius: 12,
		overflow: 'hidden',
		backgroundColor: C.card,
		transform: [{ scale: 1.02 }],
		shadowColor: '#000',
		shadowOpacity: 0.55,
		shadowRadius: 18,
		shadowOffset: { width: 0, height: 12 },
		elevation: 14,
		borderWidth: 1,
		borderColor: 'rgba(88,101,242,0.6)',
	},
})
