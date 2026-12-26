/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's page, drawn with Discord's own settings rows so it follows
 * whatever theme the app is on: the chip's switch, the window, and the log.
 *
 * Controls only. The page carries no paragraphs: the switch, the lengths, and
 * the log, under short headings.
 */
import { useState } from 'react'
import { ScrollView, StyleSheet, TextInput, Text as RNText, View } from 'react-native'
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { copyLog } from './log'
import {
	bind,
	DEFAULTS,
	isPreset,
	MAX_WINDOW,
	MIN_WINDOW,
	update,
	useSettings,
	WINDOWS,
} from './store'
import { palette } from './theme'
import type { Settings } from './store'
import type { PluginApi } from '@valenced/plugins/types'

const {
	Stack,
	TableRadioGroup,
	TableRadioRow,
	TableRow,
	TableRowGroup,
	TableSwitchRow,
	Text,
} = Design

/** The radio value that opens the typed field rather than setting a length. */
const CUSTOM = 'custom'

/** The first of Discord's icon names this build actually has. */
function iconName(names: string[]): string | undefined {
	for (const name of names) {
		try {
			if (lookupGeneratedIconComponent(name)) return name
		} catch {
			// Try the next name.
		}
	}
	return undefined
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const current = useSettings()
	const undoIcon = iconName(['TrashIcon', 'UndoIcon', 'RetryIcon'])

	// A window that is not one of the eight taps is a typed one, so the field
	// opens on it without him having to pick Custom again after a restart.
	const [typed, setTyped] = useState(() => !isPreset(current.window))

	return (
		<Page>
			{/* The page is taller than a phone screen now, so it scrolls, and the
			    last row - Copy log - clears the bottom edge. */}
			<ScrollView contentContainerStyle={styles.page}>
				<Stack spacing={24}>
				{/* The one switch: the same state the in-chat control flips. */}
				<TableRowGroup title="Undo Send">
					<TableSwitchRow
						icon={undoIcon ? <TableRowAssetIcon name={undoIcon} /> : undefined}
						label="Hold a message before it sends"
						value={current.on}
						onValueChange={(value: boolean) => update({ on: value })}
					/>
				</TableRowGroup>

				<TableRowGroup title="On/off control in the chat">
					<TableRadioGroup
						value={current.placement}
						onChange={(value: string) => {
							if (value === 'header' || value === 'bar' || value === 'off') {
								update({ placement: value })
							}
						}}
					>
						<TableRadioRow label="By the search bar" value="header" />
						<TableRadioRow label="In the chat bar" value="bar" />
						<TableRadioRow label="Not shown" value="off" />
					</TableRadioGroup>
				</TableRowGroup>

				<TableRowGroup title="Hold for">
					<TableRadioGroup
						value={typed ? CUSTOM : String(current.window)}
						onChange={(value: string) => {
							if (value === CUSTOM) {
								setTyped(true)
								return
							}
							setTyped(false)
							update({ window: Number(value) })
						}}
					>
						{WINDOWS.map(seconds => (
							<TableRadioRow
								key={seconds}
								label={`${seconds} seconds`}
								value={String(seconds)}
							/>
						))}
						<TableRadioRow label={`Custom, up to ${MAX_WINDOW}`} value={CUSTOM} />
					</TableRadioGroup>
				</TableRowGroup>

				{typed ? <WindowField window={current.window} /> : null}

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						onPress={copyLog}
					/>
				</TableRowGroup>
				</Stack>
			</ScrollView>
		</Page>
	)
}

/**
 * The typed window. Every keystroke is checked against the range, and a number
 * outside it is refused with the reason rather than saved and clamped quietly:
 * he should see what the limit is, not find his number changed behind him.
 */
function WindowField({ window }: { window: number }) {
	const [draft, setDraft] = useState(String(window))
	const [error, setError] = useState<string | null>(null)

	const type = (text: string) => {
		const digits = text.replace(/[^0-9]/g, '')
		setDraft(digits)
		if (digits.length === 0) {
			setError(null)
			return
		}
		const seconds = Number(digits)
		if (seconds < MIN_WINDOW) {
			setError(`The shortest window is ${MIN_WINDOW} seconds.`)
			return
		}
		if (seconds > MAX_WINDOW) {
			setError(`The longest window is ${MAX_WINDOW} seconds.`)
			return
		}
		setError(null)
		update({ window: seconds })
	}

	// Leaving the field with a number it refused puts the last good one back,
	// so the field never sits there holding a value the plugin is not using.
	const settle = () => {
		const seconds = Number(draft)
		if (
			draft.length === 0 ||
			!Number.isInteger(seconds) ||
			seconds < MIN_WINDOW ||
			seconds > MAX_WINDOW
		) {
			setDraft(String(window))
			setError(null)
		}
	}

	return (
		<TableRowGroup title="Custom window">
			<View style={styles.field}>
				<View style={styles.fieldText}>
					<Text variant="body-md/medium" color="text-default">
						Seconds
					</Text>
					<RNText style={error ? styles.bad : styles.hint}>
						{error ?? `${MIN_WINDOW} to ${MAX_WINDOW}`}
					</RNText>
				</View>
				<TextInput
					value={draft}
					onChangeText={type}
					onBlur={settle}
					keyboardType="number-pad"
					returnKeyType="done"
					maxLength={3}
					placeholder={String(DEFAULTS.window)}
					placeholderTextColor="#6d6f78"
					accessibilityLabel={`Custom window in seconds, ${MIN_WINDOW} to ${MAX_WINDOW}`}
					style={styles.input}
				/>
			</View>
		</TableRowGroup>
	)
}

const styles = StyleSheet.create({
	page: {
		paddingBottom: 40,
	},
	field: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	fieldText: {
		flex: 1,
		gap: 3,
	},
	hint: {
		color: '#949ba4',
		fontSize: 13,
	},
	bad: {
		color: palette.bad,
		fontSize: 13,
	},
	input: {
		width: 76,
		textAlign: 'center',
		color: '#f2f3f5',
		backgroundColor: 'rgba(255, 255, 255, 0.08)',
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 16,
	},
})
