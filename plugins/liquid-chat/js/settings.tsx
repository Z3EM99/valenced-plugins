import PageComponent from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { ScrollView, View } from 'react-native'
import {
	COLOURS,
	DefaultSettings,
	STRENGTH_PRESETS,
	buildGlass,
	clamp,
	levelFor,
	presetFor,
} from './glass'
import type { PluginApi } from '@valenced/plugins/types'
import type { ReactElement, ReactNode } from 'react'
import type { ViewStyle } from 'react-native'
import type { Colour, Settings, Strength } from './glass'

// The types package has no declaration for this subpath, so it is typed here.
const Page = PageComponent as unknown as (props: {
	children?: ReactNode
}) => ReactElement

const { Slider, TableRadioGroup, TableRadioRow, Text } = Design

type Props = { api: PluginApi<{ jsonStorage: Settings }> }

export default function SettingsComponent({ api }: Props) {
	const settings: Settings = { ...DefaultSettings, ...api.jsonStorage.use() }
	const set = (patch: Partial<Settings>) =>
		api.jsonStorage.set({ ...settings, ...patch })

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<TableRadioGroup
						title="Strength"
						value={presetFor(settings.strength) ?? ''}
						onChange={value => set({ strength: levelFor(value as Strength) })}
					>
						{STRENGTH_PRESETS.map(preset => (
							<TableRadioRow
								key={preset.value}
								value={preset.value}
								label={preset.label}
								subLabel={preset.subLabel}
							/>
						))}
					</TableRadioGroup>

					<View style={styles.card}>
						<SliderRow
							label="Strength"
							value={settings.strength}
							max={100}
							onChange={strength => set({ strength })}
						/>
					</View>

					<TableRadioGroup
						title="Colour"
						value={settings.colour}
						onChange={value => set({ colour: value as Colour })}
					>
						{COLOURS.map(([value, label]) => (
							<TableRadioRow key={value} value={value} label={label} />
						))}
					</TableRadioGroup>

					<View style={styles.note}>
						<Text variant="text-md/semibold" color="text-default">
							This phone
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							Android can not blur what sits behind the message bar, so the bar
							gets a frosted see-through look instead. The tint, the highlight
							and the shadow still follow your settings.
						</Text>
					</View>

					<View style={styles.preview}>
						<Text variant="text-md/semibold" color="text-default">
							Preview
						</Text>
						<Sample settings={{ ...settings, enabled: false }} label="None" />
						<Sample settings={settings} label={labelFor(settings)} />
					</View>

					<View style={styles.card}>
						<Text variant="text-md/semibold" color="text-default">
							Fine tuning
						</Text>
						<SliderRow
							label="Opacity"
							value={settings.opacity}
							max={100}
							onChange={opacity => set({ opacity })}
						/>
						<SliderRow
							label="Blur"
							value={settings.blur}
							max={40}
							onChange={blur => set({ blur })}
						/>
						<SliderRow
							label="Corner radius"
							value={settings.corner}
							max={28}
							onChange={corner => set({ corner })}
						/>
						<SliderRow
							label="Highlight"
							value={settings.highlight}
							max={100}
							onChange={highlight => set({ highlight })}
						/>
						<SliderRow
							label="Border"
							value={settings.border}
							max={100}
							onChange={border => set({ border })}
						/>
						<SliderRow
							label="Shadow"
							value={settings.shadow}
							max={100}
							onChange={shadow => set({ shadow })}
						/>
					</View>
				</View>
			</ScrollView>
		</Page>
	)
}

function labelFor(settings: Settings) {
	const preset = presetFor(settings.strength)
	const name =
		STRENGTH_PRESETS.find(entry => entry.value === preset)?.label ?? 'Custom'
	const colour =
		COLOURS.find(([value]) => value === settings.colour)?.[1] ?? 'White'
	return `${name} ${settings.strength} · ${colour}`
}

/** One bar drawn with the real glass styles over a stand-in for the chat. */
function Sample({ settings, label }: { settings: Settings; label: string }) {
	const glass = buildGlass(settings)

	return (
		<View style={styles.sample}>
			<View style={styles.chat}>
				<View style={[styles.line, styles.lineWide]} />
				<View style={[styles.line, styles.lineNarrow]} />
				<View style={[styles.line, styles.lineMid]} />
			</View>
			<View style={styles.sampleBar}>
				<View style={[styles.sampleBox, glass.box]}>
					{settings.enabled ? (
						<View pointerEvents="none" style={glass.frost}>
							<View style={glass.glow} />
						</View>
					) : null}
					<Text variant="text-sm/medium" color="text-default">
						{label}
					</Text>
				</View>
			</View>
		</View>
	)
}

/**
 * Discord's slider has shipped under two prop spellings (minimumValue/onValueChange
 * and minValue/onChange), so it gets both and reads whichever it wants.
 */
function sliderProps(
	label: string,
	value: number,
	max: number,
	onChange: (value: number) => void,
) {
	const update = (next: number) => onChange(clamp(next, 0, max))

	return {
		value,
		step: 1,
		minimumValue: 0,
		maximumValue: max,
		minValue: 0,
		maxValue: max,
		onValueChange: update,
		onChange: update,
		accessibilityLabel: label,
	}
}

function SliderRow({
	label,
	value,
	max,
	onChange,
}: {
	label: string
	value: number
	max: number
	onChange: (value: number) => void
}) {
	return (
		<View style={styles.sliderRow}>
			<View style={styles.sliderHeader}>
				<Text variant="text-sm/semibold" color="text-default">
					{label}
				</Text>
				<Text variant="text-sm/medium" color="text-muted">
					{String(clamp(value, 0, max))}
				</Text>
			</View>
			<Slider {...(sliderProps(label, value, max, onChange) as any)} />
		</View>
	)
}

const styles: Record<string, ViewStyle> = {
	page: { gap: 24 },
	note: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 16,
		gap: 6,
	},
	preview: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 12,
		gap: 10,
	},
	card: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 16,
		gap: 14,
	},
	sample: {
		borderRadius: 12,
		overflow: 'hidden',
		backgroundColor: '#4b45c9',
	},
	chat: {
		paddingHorizontal: 14,
		paddingTop: 12,
		paddingBottom: 34,
		gap: 7,
	},
	line: {
		height: 9,
		borderRadius: 5,
		backgroundColor: 'rgba(255, 255, 255, 0.28)',
	},
	lineWide: { width: '78%' },
	lineNarrow: { width: '46%' },
	lineMid: { width: '62%' },
	sampleBar: {
		paddingHorizontal: 10,
		paddingBottom: 10,
	},
	sampleBox: {
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	sliderRow: { gap: 4 },
	sliderHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
}
