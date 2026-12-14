/*
 * The chat bar button is placed the way "Translator" places its own, by hieuxyz00
 * (https://github.com/hieuxyz00/valenced-plugins). Copyright (C) hieuxyz00.
 * Changed for the combined Silent plugin.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. It is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details, in the LICENSE file at the repository root.
 */
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { after } from '@valenced/patcher'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { findInReactFiber } from '@valenced/utils/react'
import { createElement, useEffect, useState } from 'react'
import {
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from 'react-native'
import { copyLog } from './log'
import { FEATURE_ROWS } from './rows'
import { update, useSettings } from './store'
import { palette } from './theme'
import { SideChoice, Toggle } from './toggle'
import type { Settings } from './store'

/**
 * The quick button: a Silent button in the chat bar that opens a short sheet
 * with every switch, so a switch can be flipped without leaving the chat.
 *
 * One copy of the button sits at each end of the chat bar from the moment the
 * plugin starts. A copy draws only when the saved side is its own, so picking
 * Left or Right moves the button on the spot: the copies are already there, one
 * stops drawing and the other starts. A copy that is not drawing renders
 * nothing, so it takes no space and covers nothing.
 *
 * Every copy is the same component with the same hooks in the same order on
 * every render: the hooks run first, and only then does the copy decide whether
 * it draws. The sheet belongs to the copy that is drawing, so it is drawn by the
 * end of the chat bar the button is on.
 *
 * The sheet is drawn like the remove-confirmation sheet in Settings Layout: a
 * scrim over the app and a card in Onyx colours.
 */

type Cleanup = (...fns: Array<() => unknown>) => unknown

const LEFT_PATH =
	'modules/chat_input/native/action_buttons/ChatInputActions.tsx'
const RIGHT_PATH =
	'modules/chat_input/native/action_buttons/ChatInputRightActions.tsx'

/** One key per end, so the two copies are never mistaken for each other. */
const KEY_LEFT = 'com.z3em99.silent.quick.left'
const KEY_RIGHT = 'com.z3em99.silent.quick.right'

function SilentIcon() {
	const Icon =
		lookupGeneratedIconComponent('BellSlashIcon') ??
		lookupGeneratedIconComponent('BellIcon')
	if (!Icon) return null
	return <Icon size="md" color={palette.body} />
}

/** The button and, when it is the copy on the saved side, the sheet it opens. */
export function SilentQuick({ side }: { side: 'left' | 'right' }) {
	const current = useSettings()
	const [open, setOpen] = useState(false)
	const [confirming, setConfirming] = useState(false)

	const showing = Boolean(current.quick) && current.side === side

	// A copy that stops drawing forgets the sheet, so it does not come back later.
	useEffect(() => {
		if (!showing) {
			setOpen(false)
			setConfirming(false)
		}
	}, [showing])

	return (
		<>
			{showing ? (
				<Pressable
					testID={side === 'left' ? KEY_LEFT : KEY_RIGHT}
					accessibilityLabel="Silent"
					accessibilityRole="button"
					accessibilityState={{ selected: open }}
					onPress={() => setOpen(true)}
					hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
					style={({ pressed }) => [styles.button, pressed && styles.pressed]}
				>
					<SilentIcon />
				</Pressable>
			) : null}

			{showing ? (
				<QuickSheet
					open={open}
					confirming={confirming}
					onAskToTurnOff={() => setConfirming(true)}
					onKeepButton={() => setConfirming(false)}
					onClose={() => setOpen(false)}
					onTurnOff={() => {
						setConfirming(false)
						setOpen(false)
						update({ quick: false })
					}}
				/>
			) : null}
		</>
	)
}

/** The sheet itself. Its hooks are the first thing it does on every render. */
export function QuickSheet({
	open,
	confirming,
	onAskToTurnOff,
	onKeepButton,
	onClose,
	onTurnOff,
}: {
	open: boolean
	confirming: boolean
	onAskToTurnOff: () => void
	onKeepButton: () => void
	onClose: () => void
	onTurnOff: () => void
}) {
	const current = useSettings()

	return (
		<Modal
			visible={open}
			transparent
			animationType="fade"
			onRequestClose={onClose}
			statusBarTranslucent
		>
			<View style={styles.scrim}>
				<Pressable
					style={StyleSheet.absoluteFill}
					onPress={onClose}
					accessibilityLabel="Close Silent"
				/>
				<View style={styles.dialog}>
					<Text style={styles.dialogTitle}>Silent</Text>
					<Text style={styles.dialogBody}>
						Tap a switch to change it. The settings page has the rest.
					</Text>
					<ScrollView
						style={styles.list}
						contentContainerStyle={styles.listBody}
					>
						{FEATURE_ROWS.map(row => (
							<View key={row.key} style={styles.row}>
								<Text style={styles.rowLabel}>{row.title}</Text>
								<Toggle
									value={Boolean(current[row.key])}
									onChange={value =>
										update({ [row.key]: value } as Partial<Settings>)
									}
									label={row.title}
								/>
							</View>
						))}
						<View style={styles.row}>
							<Text style={styles.rowLabel}>Button side</Text>
							<SideChoice
								value={current.side}
								onChange={side => update({ side })}
							/>
						</View>
					</ScrollView>

					<Pressable
						style={({ pressed }) => [styles.turnOff, pressed && styles.pressed]}
						accessibilityRole="button"
						accessibilityLabel="Turn the Silent button off"
						onPress={onAskToTurnOff}
					>
						<Text style={styles.turnOffText}>Turn the button off</Text>
					</Pressable>

					<View style={styles.actions}>
						<Pressable
							style={({ pressed }) => [
								styles.secondary,
								pressed && styles.pressed,
							]}
							accessibilityRole="button"
							accessibilityLabel="Copy log"
							onPress={copyLog}
						>
							<Text style={styles.secondaryText}>Copy log</Text>
						</Pressable>
						<Pressable
							style={({ pressed }) => [styles.close, pressed && styles.pressed]}
							accessibilityRole="button"
							accessibilityLabel="Close"
							onPress={onClose}
						>
							<Text style={styles.closeText}>Close</Text>
						</Pressable>
					</View>
				</View>

				{confirming ? (
					<View style={styles.overlay}>
						<Pressable
							style={StyleSheet.absoluteFill}
							onPress={onKeepButton}
							accessibilityLabel="Cancel"
						/>
						<View style={styles.dialog}>
							<Text style={styles.dialogTitle}>Turn the button off?</Text>
							<Text style={styles.dialogBody}>
								The Silent button leaves the chat bar. The switches keep
								working, and the button can be brought back from the settings
								page.
							</Text>
							<View style={styles.actions}>
								<Pressable
									style={({ pressed }) => [
										styles.secondary,
										pressed && styles.pressed,
									]}
									accessibilityRole="button"
									accessibilityLabel="Cancel"
									onPress={onKeepButton}
								>
									<Text style={styles.secondaryText}>Cancel</Text>
								</Pressable>
								<Pressable
									style={({ pressed }) => [
										styles.danger,
										pressed && styles.pressed,
									]}
									accessibilityRole="button"
									accessibilityLabel="Turn off"
									onPress={onTurnOff}
								>
									<Text style={styles.dangerText}>Turn off</Text>
								</Pressable>
							</View>
						</View>
					</View>
				) : null}
			</View>
		</Modal>
	)
}

/** Puts this end's copy in the row, once. */
function insertButton(tree: any, side: 'left' | 'right') {
	const node = findInReactFiber(
		tree,
		(candidate: any): candidate is { props: { children: any[] } } =>
			!!candidate &&
			typeof candidate === 'object' &&
			Array.isArray(candidate?.props?.children),
	)
	if (!node) return tree

	const children: any[] = node.props.children
	const key = side === 'left' ? KEY_LEFT : KEY_RIGHT
	const at = children.findIndex(
		child => !!child && typeof child === 'object' && child.key === key,
	)
	if (at !== -1) return tree

	const element = createElement(SilentQuick, { key, side })
	if (side === 'left') children.push(element)
	else children.unshift(element)
	return tree
}

export function installQuickButton(cleanup: Cleanup): void {
	cleanup(
		getModuleWithImportedPath(LEFT_PATH, ({ default: Actions }: any) => {
			if (Actions)
				cleanup(
					after(Actions, 'type', (tree: any) => insertButton(tree, 'left')),
				)
		}) as any,
	)
	cleanup(
		getModuleWithImportedPath(RIGHT_PATH, ({ default: Actions }: any) => {
			if (Actions)
				cleanup(
					after(Actions, 'type', (tree: any) => insertButton(tree, 'right')),
				)
		}) as any,
	)
}

const styles = StyleSheet.create({
	button: {
		width: 40,
		height: 40,
		alignItems: 'center',
		justifyContent: 'center',
	},
	pressed: { opacity: 0.6 },
	scrim: {
		flex: 1,
		backgroundColor: palette.scrim,
		alignItems: 'center',
		justifyContent: 'center',
		padding: 24,
	},
	dialog: {
		width: '100%',
		maxWidth: 420,
		backgroundColor: palette.card,
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: palette.line,
		padding: 16,
	},
	dialogTitle: { color: palette.text, fontSize: 17, fontWeight: '700' },
	dialogBody: {
		color: palette.muted,
		fontSize: 13,
		lineHeight: 19,
		marginTop: 6,
	},
	list: { marginTop: 8, maxHeight: 360 },
	listBody: { paddingVertical: 2 },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingVertical: 9,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: palette.line,
	},
	rowLabel: {
		color: palette.body,
		fontSize: 15,
		fontWeight: '600',
		flex: 1,
		paddingRight: 12,
	},
	turnOff: {
		marginTop: 12,
		borderWidth: 1,
		borderColor: palette.line,
		borderRadius: 9,
		paddingVertical: 9,
		alignItems: 'center',
	},
	turnOffText: { color: palette.red, fontSize: 14, fontWeight: '600' },
	actions: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 12,
	},
	secondary: {
		paddingHorizontal: 14,
		paddingVertical: 9,
		borderRadius: 9,
		borderWidth: 1,
		borderColor: palette.line,
	},
	secondaryText: { color: palette.body, fontSize: 14, fontWeight: '600' },
	close: {
		paddingHorizontal: 16,
		paddingVertical: 9,
		borderRadius: 9,
		backgroundColor: palette.trackOff,
	},
	closeText: { color: palette.text, fontSize: 14, fontWeight: '600' },
	overlay: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		bottom: 0,
		backgroundColor: palette.scrim,
		alignItems: 'center',
		justifyContent: 'center',
		padding: 24,
	},
	danger: {
		paddingHorizontal: 16,
		paddingVertical: 9,
		borderRadius: 9,
		backgroundColor: palette.red,
	},
	dangerText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
})
