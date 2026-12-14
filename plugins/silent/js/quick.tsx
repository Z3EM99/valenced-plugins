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
import { createElement, useState } from 'react'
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
import { settings, update, useSettings } from './store'
import { palette } from './theme'
import { SideChoice, Toggle } from './toggle'
import type { Settings } from './store'

/**
 * The quick button: a Silent button in the chat bar that opens a short sheet
 * with every switch, so a switch can be flipped without leaving the chat.
 *
 * The same element key is looked for and taken out of the row before the button
 * is put back on its side, so a redraw never stacks a second one, and the button
 * is a sibling of the chat bar's own buttons rather than something laid over them.
 *
 * The sheet is drawn like the remove-confirmation sheet in Settings Layout: a
 * scrim over the app and a card in Onyx colours.
 */

type Cleanup = (...fns: Array<() => unknown>) => unknown

const LEFT_PATH =
	'modules/chat_input/native/action_buttons/ChatInputActions.tsx'
const RIGHT_PATH =
	'modules/chat_input/native/action_buttons/ChatInputRightActions.tsx'
const BUTTON_KEY = 'com.z3em99.silent.quick'

function SilentIcon({ size = 24 }: { size?: number }) {
	const Icon =
		lookupGeneratedIconComponent('BellSlashIcon') ??
		lookupGeneratedIconComponent('BellIcon')
	if (!Icon) return null
	return (
		<Icon
			size="md"
			color={palette.body}
			style={{ width: size, height: size }}
		/>
	)
}

export function QuickButton() {
	const current = useSettings()
	const [open, setOpen] = useState(false)

	// Turning it off takes the button away at once, without waiting for the chat bar to redraw.
	if (!current.quick) return null

	return (
		<>
			<Pressable
				testID={BUTTON_KEY}
				accessibilityLabel="Silent"
				accessibilityRole="button"
				accessibilityState={{ selected: open }}
				onPress={() => setOpen(true)}
				hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
				style={({ pressed }) => [styles.button, pressed && styles.pressed]}
			>
				<SilentIcon />
			</Pressable>
			<QuickSheet open={open} onClose={() => setOpen(false)} />
		</>
	)
}

function QuickSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
	const current = useSettings()
	// The only hook this version adds to 1.0.2's sheet, and it runs on every render.
	const [confirming, setConfirming] = useState(false)

	// Closing always forgets a question that was never answered, without another hook.
	const close = () => {
		setConfirming(false)
		onClose()
	}

	return (
		<Modal
			visible={open}
			transparent
			animationType="fade"
			onRequestClose={close}
			statusBarTranslucent
		>
			<View style={styles.scrim}>
				<Pressable
					style={StyleSheet.absoluteFill}
					onPress={close}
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
						onPress={() => setConfirming(true)}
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
							onPress={close}
						>
							<Text style={styles.closeText}>Close</Text>
						</Pressable>
					</View>
				</View>

				{confirming ? (
					<View style={styles.overlay}>
						<Pressable
							style={StyleSheet.absoluteFill}
							onPress={() => setConfirming(false)}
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
									onPress={() => setConfirming(false)}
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
									onPress={() => {
										setConfirming(false)
										onClose()
										update({ quick: false })
									}}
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
	const at = children.findIndex(
		child => child && typeof child === 'object' && child.key === BUTTON_KEY,
	)
	if (at !== -1) children.splice(at, 1)

	const current = settings()
	if (!current.quick || current.side !== side) return tree

	const button = createElement(QuickButton, { key: BUTTON_KEY })
	if (side === 'left') children.push(button)
	else children.unshift(button)
	return tree
}

/**
 * Keeps one row drawing when the settings change, so the button can move from
 * one row to the other without a reload.
 *
 * The row on its own only redraws when the app redraws it, which is why the
 * side used to need a reload. This wraps the row's component in one that reads
 * the settings, and gives the row a key that is its side: when the side changes
 * the key changes, so React throws the old row's tree away and mounts a fresh
 * one in the other row. Nothing is reused, so no fiber sees a different number
 * of hooks, which is what broke the two-copy builds.
 */
function installSide(
	cleanup: Cleanup,
	path: string,
	side: 'left' | 'right',
): void {
	cleanup(
		getModuleWithImportedPath(path, (module: any) => {
			const Actions = module?.default
			if (!Actions) return

			cleanup(after(Actions, 'type', (tree: any) => insertButton(tree, side)))

			try {
				const Wrapped = (props: any) => {
					const current = useSettings()
					return createElement(Actions, { ...props, key: current.side })
				}
				module.default = Wrapped
				cleanup(() => {
					if (module.default === Wrapped) module.default = Actions
				})
			} catch {
				// If the row cannot be wrapped, the side simply lands on the next redraw.
			}
		}) as any,
	)
}

export function installQuickButton(cleanup: Cleanup): void {
	installSide(cleanup, LEFT_PATH, 'left')
	installSide(cleanup, RIGHT_PATH, 'right')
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
