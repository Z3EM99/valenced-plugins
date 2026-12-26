/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The calendar. It draws its own surfaces rather than Discord's rows, because a
 * month grid is not a list of settings: near black behind, one raised card for
 * the grid, one accent for the day picked and for today, and a type scale that
 * runs from the small label at the top to the month's own name.
 *
 * Every day in the month is tappable, including days with no messages: the
 * answer for an empty day is a line that says so, not a greyed-out square that
 * leaves him guessing whether the tap missed.
 */
import { useEffect, useState } from 'react'
import {
	ActivityIndicator,
	Modal,
	Pressable,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from 'react-native'
import { channelInfo, selectedChannelId } from './channel'
import { log, toast } from './log'
import { firstMessageOfDay } from './messages'
import { jumpToMessage } from './jump'
import { useSettings } from './store'
import { metrics, palette } from './theme'
import {
	MONTHS,
	WEEKDAY_LABELS,
	addDays,
	daysInMonth,
	formatDay,
	formatMonth,
	monthGrid,
	startOfDay,
	weekdayOrder,
} from './time'
import { Wheel } from './wheel'
import type { WeekStart } from './store'

/** Sunday is 0 in `Date.getDay()`, which is what the grid counts with. */
const WEEK_START_INDEX: Record<WeekStart, number> = { sun: 0, mon: 1, sat: 6 }

type Status = { kind: 'info' | 'empty' | 'error'; text: string }

/**
 * The day he last landed on in each chat, so opening the calendar again starts
 * where he left off instead of jumping back to today.
 */
const lastDay = new Map<string, number>()

function monthOf(ms: number): { year: number; month: number } {
	const date = new Date(ms)
	return { year: date.getFullYear(), month: date.getMonth() }
}

interface Opening {
	id: string | null
	name: string | null
	/** The day it starts on: the last one he landed on here, or today. */
	start: number
}

function opening(): Opening {
	const id = selectedChannelId()
	const info = id ? channelInfo(id) : null
	const start = (id && lastDay.get(id)) || startOfDay(Date.now())
	return { id, name: info?.name ?? null, start }
}

export function CalendarSheet({
	open,
	onClose,
}: {
	open: boolean
	onClose: () => void
}) {
	const current = useSettings()
	const weekStart = WEEK_START_INDEX[current.weekStart] ?? 6
	const { width } = useWindowDimensions()
	// The cells are measured from the card itself once it has been laid out, so
	// seven of them and six gaps fill the row exactly on any screen: nothing is
	// left over to be spread out as gaps, and no padding is guessed at.
	const [cardWidth, setCardWidth] = useState(0)
	// What the seven cells have to share: the card's width, less its own padding,
	// the rows' padding and the six gaps between the cells.
	const sideWidth = metrics.cardPad * 2 + metrics.rowPad * 2 + metrics.gap * 6
	const cell = Math.max(
		26,
		Math.min(
			metrics.maxCell,
			Math.floor(((cardWidth || width - metrics.pad * 2) - sideWidth) / 7),
		),
	)
	// Rows are shorter than columns on purpose: a square cell leaves a band of
	// empty card above and below every number, which is the dead space in a grid
	// that only has to hold a day.
	const rowHeight = Math.max(26, Math.min(34, Math.round(cell * 0.68)))
	// The disc is the circle a day is drawn in: the smaller of the two, and a
	// little under the row so it never touches the card's edge.
	const disc = Math.max(24, Math.min(cell, rowHeight) - 4)

	const [first] = useState(() => opening())
	const [selected, setSelected] = useState(first.start)
	const [view, setView] = useState(() => monthOf(first.start))
	const [busy, setBusy] = useState<string | null>(null)
	const [status, setStatus] = useState<Status | null>(null)
	const [channelId, setChannelId] = useState<string | null>(first.id)
	const [channelName, setChannelName] = useState<string | null>(first.name)

	// Each opening starts from the chat that is on screen now, not the one the
	// sheet was last used on.
	useEffect(() => {
		if (!open) return
		const next = opening()
		setChannelId(next.id)
		setChannelName(next.name)
		setSelected(next.start)
		setView(monthOf(next.start))
		setStatus(null)
		setBusy(null)
	}, [open])

	const grid = monthGrid(view.year, view.month, weekStart)
	const weeks = Math.ceil((grid.offset + grid.days) / 7)
	const todayStart = startOfDay(Date.now())

	const chosen = new Date(selected)
	const chosenYear = chosen.getFullYear()
	const chosenMonth = chosen.getMonth()
	const chosenDay = chosen.getDate()
	const dayItems = Array.from({ length: daysInMonth(chosenYear, chosenMonth) }, (_, i) => ({
		value: i + 1,
		label: String(i + 1),
	}))
	const monthItems = MONTHS.map((name, index) => ({ value: index, label: name }))
	const firstYear = 2015
	const lastYear = Math.max(new Date().getFullYear(), chosenYear)
	const yearItems = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => ({
		value: firstYear + i,
		label: String(firstYear + i),
	}))

	/** A turn of a wheel moves the chosen day, and the grid with it. */
	function setDate(year: number, month: number, day: number): void {
		const clamped = Math.min(day, daysInMonth(year, month))
		setSelected(new Date(year, month, clamped).getTime())
		setView({ year, month })
		setStatus(null)
	}

	function shiftMonth(delta: number): void {
		setStatus(null)
		setView(next => {
			const date = new Date(next.year, next.month + delta, 1)
			return { year: date.getFullYear(), month: date.getMonth() }
		})
	}

	async function goTo(dayStart: number): Promise<void> {
		if (busy) return
		const id = channelId
		if (!id) {
			setStatus({ kind: 'info', text: 'Open a chat first, then pick a day.' })
			return
		}

		setSelected(dayStart)
		setBusy(`${dayStart}`)
		setStatus(null)

		const result = await firstMessageOfDay(id, dayStart)
		setBusy(null)

		if (result.kind === 'found') {
			lastDay.set(id, dayStart)
			const info = channelInfo(id)
			const jump = jumpToMessage(id, info?.guildId ?? null, result.messageId)
			log(`landing on ${formatDay(dayStart)} via ${jump.how}`)
			toast(
				jump.ok
					? `First message of ${formatDay(dayStart)}`
					: `${formatDay(dayStart)}: open the chat yourself, the jump did not take`,
			)
			onClose()
			return
		}

		if (result.kind === 'empty') {
			setStatus({ kind: 'empty', text: `No messages on ${formatDay(dayStart)}` })
			return
		}

		setStatus({ kind: 'error', text: result.message })
	}

	const selectedKey = `${selected}`

	return (
		<Modal
			visible={open}
			transparent
			animationType="fade"
			statusBarTranslucent
			onRequestClose={onClose}
		>
			<View style={styles.root}>
				<Pressable style={styles.backdrop} onPress={onClose} />

				<View style={styles.sheet}>
					<View style={styles.handle} />

					<View style={styles.head}>
						<View style={styles.headText}>
							<Text style={styles.eyebrow}>JUMP TO DATE</Text>
							<Text style={styles.chat} numberOfLines={1}>
								{channelName ?? 'No chat open'}
							</Text>
						</View>
						<Pressable onPress={onClose} hitSlop={14} style={styles.close}>
							<Text style={styles.closeGlyph}>✕</Text>
						</Pressable>
					</View>

					<View style={styles.wheels}>
						<Wheel
							items={dayItems}
							index={chosenDay - 1}
							onIndex={position => setDate(chosenYear, chosenMonth, position + 1)}
							width={50}
						/>
						<Wheel
							items={monthItems}
							index={chosenMonth}
							onIndex={position => setDate(chosenYear, position, chosenDay)}
							width={118}
						/>
						<Wheel
							items={yearItems}
							index={yearItems.findIndex(item => item.value === chosenYear)}
							onIndex={position => setDate(yearItems[position].value, chosenMonth, chosenDay)}
							width={80}
						/>
						<Pressable
							onPress={() => void goTo(selected)}
							style={({ pressed }) => [styles.go, pressed && styles.pressed]}
						>
							<Text style={styles.goLabel}>Go</Text>
						</Pressable>
					</View>

					<View style={styles.monthRow}>
						<Pressable
							onPress={() => shiftMonth(-1)}
							hitSlop={10}
							style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}
						>
							<Text style={styles.monthArrow}>‹</Text>
						</Pressable>
						<Text style={styles.month}>{formatMonth(view.year, view.month)}</Text>
						<Pressable
							onPress={() => shiftMonth(1)}
							hitSlop={10}
							style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}
						>
							<Text style={styles.monthArrow}>›</Text>
						</Pressable>
					</View>

					<View
						style={styles.card}
						onLayout={event => setCardWidth(event.nativeEvent.layout.width)}
					>
						<View style={styles.weekRow}>
							{weekdayOrder(weekStart).map(day => (
								<View key={day} style={[styles.cellSlot, { height: rowHeight }]}>
									<Text style={styles.weekday}>
										{WEEKDAY_LABELS[day].slice(0, 2)}
									</Text>
								</View>
							))}
						</View>

						{Array.from({ length: weeks }, (_, row) => (
							<View key={row} style={styles.week}>
								{Array.from({ length: 7 }, (_, column) => {
									const dayNumber = row * 7 + column - grid.offset + 1
									if (dayNumber < 1 || dayNumber > grid.days) {
										return (
											<View key={column} style={[styles.cellSlot, { height: rowHeight }]} />
										)
									}
									const dayStart = new Date(
										view.year,
										view.month,
										dayNumber,
									).getTime()
									const isSelected = dayStart === selected
									const isToday = dayStart === todayStart
									const isBusy = busy === `${dayStart}`
									return (
										<Pressable
											key={column}
											onPress={() => void goTo(dayStart)}
											style={({ pressed }) => [
												styles.day,
												{ height: rowHeight },
												pressed && styles.pressed,
											]}
										>
											<View
												style={[
													styles.disc,
													{ width: disc, height: disc, borderRadius: disc / 2 },
													isSelected && styles.discSelected,
													!isSelected && isToday && styles.discToday,
												]}
											>
												{isBusy ? (
													<ActivityIndicator size="small" color={palette.accent} />
												) : (
													<Text
														style={[
															styles.dayText,
															isSelected && styles.dayTextSelected,
															!isSelected && isToday && styles.dayTextToday,
														]}
													>
														{dayNumber}
													</Text>
												)}
											</View>
										</Pressable>
									)
								})}
							</View>
						))}
					</View>

					<Text style={styles.caption}>{formatDay(selected)}</Text>

					<View style={styles.footer}>
						<Pressable
							onPress={() => void goTo(addDays(selected, -1))}
							style={({ pressed }) => [styles.step, pressed && styles.pressed]}
						>
							<Text style={styles.stepArrow}>‹</Text>
							<Text style={styles.stepLabel}>Prev day</Text>
						</Pressable>

						<Pressable
							onPress={() => void goTo(todayStart)}
							style={({ pressed }) => [
								styles.today,
								pressed && styles.pressed,
								selectedKey === `${todayStart}` && styles.todayActive,
							]}
						>
							<Text style={styles.todayLabel}>Today</Text>
						</Pressable>

						<Pressable
							onPress={() => void goTo(addDays(selected, 1))}
							style={({ pressed }) => [styles.step, pressed && styles.pressed]}
						>
							<Text style={styles.stepLabel}>Next day</Text>
							<Text style={styles.stepArrow}>›</Text>
						</Pressable>
					</View>

					{status ? (
						<View style={styles.statusRow}>
							<Text
								style={[
									styles.status,
									status.kind === 'empty' && styles.statusEmpty,
									status.kind === 'error' && styles.statusError,
								]}
							>
								{status.text}
							</Text>
						</View>
					) : null}
				</View>
			</View>
		</Modal>
	)
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
		justifyContent: 'flex-end',
	},
	backdrop: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		backgroundColor: palette.backdrop,
	},
	sheet: {
		// Above the backdrop: a positioned sibling would otherwise paint over it.
		zIndex: 1,
		backgroundColor: palette.sheet,
		borderTopLeftRadius: metrics.radius,
		borderTopRightRadius: metrics.radius,
		borderTopWidth: 1,
		borderColor: palette.lineSoft,
		paddingHorizontal: metrics.pad,
		paddingTop: 8,
		paddingBottom: 20,
	},
	handle: {
		alignSelf: 'center',
		width: 38,
		height: 4,
		borderRadius: 2,
		backgroundColor: palette.off,
		marginBottom: 10,
	},
	head: {
		flexDirection: 'row',
		alignItems: 'flex-start',
	},
	headText: {
		flex: 1,
	},
	eyebrow: {
		color: palette.muted,
		fontSize: 11,
		letterSpacing: 1.6,
		fontWeight: '600',
	},
	chat: {
		color: palette.strong,
		fontSize: 22,
		fontWeight: '700',
		marginTop: 4,
	},
	close: {
		width: 32,
		height: 32,
		borderRadius: 16,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
	},
	closeGlyph: {
		color: palette.dim,
		fontSize: 14,
		fontWeight: '600',
	},
	wheels: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 12,
	},
	go: {
		width: 66,
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 10,
		borderRadius: 12,
		backgroundColor: palette.accent,
	},
	goLabel: {
		color: palette.onAccent,
		fontSize: 13,
		fontWeight: '700',
	},
	monthRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 14,
		marginBottom: 10,
	},
	monthButton: {
		width: 36,
		height: 36,
		borderRadius: 18,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
	},
	monthArrow: {
		color: palette.text,
		fontSize: 20,
		lineHeight: 22,
		marginTop: -2,
	},
	month: {
		color: palette.strong,
		fontSize: 17,
		fontWeight: '600',
		letterSpacing: 0.2,
	},
	card: {
		backgroundColor: palette.card,
		borderRadius: 20,
		borderWidth: 1,
		borderColor: palette.lineSoft,
		// No padding above or below the rows: the card is the rows.
		paddingHorizontal: metrics.cardPad,
		overflow: 'hidden',
	},
	weekRow: {
		flexDirection: 'row',
		justifyContent: 'flex-start',
		alignItems: 'center',
		paddingHorizontal: metrics.rowPad,
		gap: metrics.gap,
	},
	week: {
		flexDirection: 'row',
		justifyContent: 'flex-start',
		paddingHorizontal: metrics.rowPad,
		gap: metrics.gap,
	},
	weekday: {
		color: palette.muted,
		fontSize: 11,
		fontWeight: '600',
		letterSpacing: 0.8,
		textAlign: 'center',
	},
	cellSlot: {
		flexGrow: 1,
		flexShrink: 1,
		flexBasis: 0,
	},
	day: {
		flexGrow: 1,
		flexShrink: 1,
		flexBasis: 0,
		alignItems: 'center',
		justifyContent: 'center',
	},
	disc: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	discSelected: {
		backgroundColor: palette.accent,
	},
	discToday: {
		borderWidth: 1,
		borderColor: palette.accent,
	},
	dayText: {
		color: palette.text,
		fontSize: 16,
		fontWeight: '500',
	},
	dayTextSelected: {
		color: palette.onAccent,
		fontWeight: '700',
	},
	dayTextToday: {
		color: palette.accent,
		fontWeight: '700',
	},
	caption: {
		color: palette.dim,
		fontSize: 13,
		textAlign: 'center',
		marginTop: 18,
	},
	footer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 12,
		gap: 8,
	},
	step: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingVertical: 11,
		paddingHorizontal: 14,
		borderRadius: 14,
		backgroundColor: palette.card,
		borderWidth: 1,
		borderColor: palette.line,
	},
	stepArrow: {
		color: palette.dim,
		fontSize: 17,
		lineHeight: 19,
	},
	stepLabel: {
		color: palette.text,
		fontSize: 13,
		fontWeight: '600',
	},
	today: {
		paddingVertical: 11,
		paddingHorizontal: 18,
		borderRadius: 14,
		backgroundColor: palette.cardSoft,
		borderWidth: 1,
		borderColor: palette.line,
	},
	todayActive: {
		borderColor: palette.accent,
	},
	todayLabel: {
		color: palette.strong,
		fontSize: 13,
		fontWeight: '700',
	},
	statusRow: {
		marginTop: 10,
	},
	status: {
		color: palette.dim,
		fontSize: 13,
		textAlign: 'center',
	},
	statusEmpty: {
		color: palette.muted,
	},
	statusError: {
		color: palette.bad,
	},
	pressed: {
		opacity: 0.7,
	},
})
