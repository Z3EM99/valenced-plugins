import type { ViewStyle } from 'react-native'

export type Strength = 'clear' | 'regular' | 'strong'
export type Colour = 'white' | 'blue' | 'violet' | 'rose' | 'mint'

export interface Settings {
	enabled: boolean
	/** How thick the glass reads, 0 to 100. The presets are points on this scale. */
	strength: number
	colour: Colour
	opacity: number
	blur: number
	corner: number
	highlight: number
	border: number
	shadow: number
}

export const STRENGTH_PRESETS: Array<{
	value: Strength
	label: string
	subLabel: string
	level: number
}> = [
	{
		value: 'clear',
		label: 'Clear',
		subLabel: 'The lightest frost, the chat stays readable through it.',
		level: 20,
	},
	{
		value: 'regular',
		label: 'Regular',
		subLabel: 'Balanced frost, the default look.',
		level: 45,
	},
	{
		value: 'strong',
		label: 'Strong',
		subLabel: 'Thick glass, the chat behind it fades out.',
		level: 80,
	},
]

export const COLOURS: Array<[Colour, string]> = [
	['white', 'White'],
	['blue', 'Blue'],
	['violet', 'Violet'],
	['rose', 'Rose'],
	['mint', 'Mint'],
]

export const DefaultSettings: Settings = {
	enabled: true,
	strength: 45,
	colour: 'blue',
	opacity: 70,
	blur: 10,
	corner: 20,
	highlight: 45,
	border: 18,
	shadow: 30,
}

/** The preset the current strength sits on, or null when it sits between two. */
export const presetFor = (level: number): Strength | null =>
	STRENGTH_PRESETS.find(preset => Math.abs(preset.level - level) <= 2)?.value ??
	null

export const levelFor = (preset: Strength): number =>
	STRENGTH_PRESETS.find(entry => entry.value === preset)?.level ?? 45

const TINT: Record<Colour, [number, number, number]> = {
	white: [255, 255, 255],
	blue: [96, 140, 255],
	violet: [146, 112, 255],
	rose: [255, 138, 178],
	mint: [110, 232, 196],
}

/** Keeps a slider inside the range the style values expect. */
export const clamp = (value: number, min: number, max: number) =>
	Math.min(max, Math.max(min, Math.round(value)))

const alpha = (value: number) => Math.min(1, Math.max(0, value))

const rgba = (rgb: [number, number, number], value: number) =>
	`rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha(value).toFixed(3)})`

export interface Glass {
	/** The bar itself: tint, hairline border, top highlight and drop shadow. */
	box: ViewStyle
	/** A full-size layer inside the bar that softens the highlight. */
	frost: ViewStyle
	/** The bright band across the top edge, drawn inside the frost layer. */
	glow: ViewStyle
}

export function buildGlass(settings: Settings): Glass {
	const tint = TINT[settings.colour] ?? TINT.white
	const strength = clamp(settings.strength, 0, 100) / 100
	const opacity = clamp(settings.opacity, 0, 100) / 100
	const highlightAlpha = (clamp(settings.highlight, 0, 100) / 100) * 0.55
	const borderAlpha = (clamp(settings.border, 0, 100) / 100) * 0.45
	const shadowAlpha = (clamp(settings.shadow, 0, 100) / 100) * 0.55
	const blur = clamp(settings.blur, 0, 40)
	const radius = clamp(settings.corner, 0, 28)

	const box: ViewStyle = {
		backgroundColor: rgba(tint, strength * 0.75 * opacity),
		borderRadius: radius,
		borderWidth: 1,
		borderColor: rgba([255, 255, 255], borderAlpha),
		borderTopColor: rgba([255, 255, 255], borderAlpha + highlightAlpha),
		boxShadow: `0px 10px 26px rgba(0, 0, 0, ${alpha(shadowAlpha).toFixed(3)})`,
	}

	const frost: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		borderRadius: Math.max(0, radius - 1),
		overflow: 'hidden',
	}

	if (blur > 0) frost.filter = [{ blur }]

	const glow: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		height: Math.max(8, Math.round(radius * 0.8)),
		backgroundColor: rgba([255, 255, 255], highlightAlpha * 0.75),
		borderTopLeftRadius: Math.max(0, radius - 1),
		borderTopRightRadius: Math.max(0, radius - 1),
	}

	return { box, frost, glow }
}
