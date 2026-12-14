/**
 * The quick button: a Silent button in the chat bar that opens a short sheet
 * with every switch, so a switch can be flipped without leaving the chat.
 *
 * The button goes into the chat bar the way the Translator plugin puts its own
 * there (hieuxyz00/valenced-plugins, GPL-3.0): the same element key is looked
 * for and taken out of the row before the button is put back on its side, so a
 * redraw never stacks a second one.
 *
 * The sheet is drawn like the remove-confirmation sheet in Settings Layout: a
 * scrim over the app and a card in Onyx colours.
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
import { FEATURE_ROWS } from './rows'
import { settings, update, useSettings } from './store'
import { palette } from './theme'
import { Toggle } from './toggle'
import type { Settings } from './store'

type Cleanup = (...fns: Array<() => unknown>) => unknown

const LEFT_PATH =
	'modules/chat_input/native/action_buttons/ChatInputActions.tsx'
const RIGHT_PATH =
	'modules/chat_input/native/action_buttons/ChatInputRightActions.tsx'
const BUTTON_KEY = 'com.z3em99.silent.quick'

/** Which end of the chat bar the button sits on. */
const SIDE: 'left' | 'right' = 'left'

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

function QuickButton() {
	const [open, setOpen] = useState(false)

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
					</ScrollView>
					<View style={styles.actions}>
						<Pressable
							style={styles.close}
							onPress={onClose}
							accessibilityRole="button"
							accessibilityLabel="Close"
						>
							<Text style={styles.closeText}>Close</Text>
						</Pressable>
					</View>
				</View>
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

	if (!settings().quick || SIDE !== side) return tree

	const button = createElement(QuickButton, { key: BUTTON_KEY })
	if (side === 'left') children.push(button)
	else children.unshift(button)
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
	actions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 12 },
	close: {
		paddingHorizontal: 16,
		paddingVertical: 9,
		borderRadius: 9,
		backgroundColor: palette.trackOff,
	},
	closeText: { color: palette.text, fontSize: 14, fontWeight: '600' },
})
