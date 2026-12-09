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
	/** The glass tint: 'auto' follows the colour preset, otherwise a hex colour. */
	veilColour: string
	/** A photo used only inside the settings preview. */
	previewImage: string
	/** A photo painted behind the chat itself. */
	chatImage: string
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

/** Colours offered for the glass tint, the first one follows the preset. */
export const TINT_CHOICES: Array<[string, string]> = [
	['auto', 'Preset'],
	['#ffffff', 'White'],
	['#c8ccd4', 'Grey'],
	['#7aa2ff', 'Blue'],
	['#b79bff', 'Violet'],
	['#ff9ec4', 'Rose'],
	['#7fe3c8', 'Mint'],
	['#ffc27a', 'Amber'],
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
	veilColour: 'auto',
	previewImage: '',
	chatImage: '',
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

/** '#7aa2ff' to [122, 162, 255], or null when the value is not a hex colour. */
const hexToRgb = (hex: string): [number, number, number] | null => {
	const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
	if (!match) return null
	const value = parseInt(match[1], 16)
	return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/** The tint the glass uses: the chosen colour, or the colour preset. */
const tintFor = (settings: Settings): [number, number, number] => {
	const chosen =
		settings.veilColour && settings.veilColour !== 'auto'
			? hexToRgb(settings.veilColour)
			: null
	return chosen ?? TINT[settings.colour] ?? TINT.white
}

const alpha = (value: number) => Math.min(1, Math.max(0, value))

const rgba = (rgb: [number, number, number], value: number) =>
	`rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha(value).toFixed(3)})`

export interface Glass {
	/** The bar itself: tint, hairline border and drop shadow. */
	box: ViewStyle
	/** A full-size layer under the content that blurs the chat on iOS. */
	frost: ViewStyle
	/**
	 * A full-size tint painted over the content. Discord draws its own panels
	 * inside the bar (the input row, the reply banner), and those are rendered
	 * inside child components, so they can not be cleared from the bar's own
	 * element tree. This layer tints them so the whole bar reads as one glass
	 * surface from top to bottom.
	 */
	veil: ViewStyle
	/** The bright band across the top edge, painted over the veil. */
	glow: ViewStyle
	/** A faint line along the bottom edge, which makes the glass read as a solid. */
	lip: ViewStyle
}

export function buildGlass(settings: Settings): Glass {
	const tint = tintFor(settings)
	const strength = clamp(settings.strength, 0, 100) / 100
	const opacity = clamp(settings.opacity, 0, 100) / 100
	const highlightAlpha = (clamp(settings.highlight, 0, 100) / 100) * 0.55
	const borderAlpha = (clamp(settings.border, 0, 100) / 100) * 0.45
	const shadowAlpha = (clamp(settings.shadow, 0, 100) / 100) * 0.55
	const blur = clamp(settings.blur, 0, 40)
	const radius = clamp(settings.corner, 0, 28)

	const box: ViewStyle = {
		backgroundColor: rgba(tint, strength * 0.6 * opacity),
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

	const veil: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		borderRadius: Math.max(0, radius - 1),
		backgroundColor: rgba(tint, strength * 0.35 * opacity),
	}

	const glow: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		height: Math.max(10, Math.round(radius * 0.9)),
		backgroundColor: rgba([255, 255, 255], highlightAlpha * 0.75),
		borderTopLeftRadius: Math.max(0, radius - 1),
		borderTopRightRadius: Math.max(0, radius - 1),
	}

	const lip: ViewStyle = {
		position: 'absolute',
		left: Math.max(0, radius - 1),
		right: Math.max(0, radius - 1),
		bottom: 0,
		height: 1,
		backgroundColor: rgba([255, 255, 255], borderAlpha * 0.7),
	}

	return { box, frost, veil, glow, lip }
}
