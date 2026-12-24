import type { ViewStyle } from 'react-native'

export type Strength = 'clear' | 'regular' | 'strong'
export type Colour = 'white' | 'blue' | 'violet' | 'rose' | 'mint'

/** The reply banner carries its own tint, so it can be styled apart. */
export interface ReplySettings {
	strength: number
	opacity: number
	blur: number
	darkness: number
	/** How far the glass is lifted towards white, on its own slider. */
	brightness: number
	corner: number
	highlight: number
	border: number
	shadow: number
	/** The banner's tint: 'auto' follows the colour preset, otherwise a hex. */
	veilColour: string
	/** The banner's hairline colour: 'auto' follows the tint, otherwise a hex. */
	borderColour: string
	/** A photo drawn behind the reply banner only. */
	image: string
	/** A photo drawn inside the reply preview only, apart from the chat one. */
	previewImage: string
}

export interface Settings {
	enabled: boolean
	/** How thick the glass reads, 0 to 100. The presets are points on this scale. */
	strength: number
	colour: Colour
	opacity: number
	/** How misty the glass reads: a haze in its own tint, never white. */
	blur: number
	/** How much the glass darkens what sits behind it, on its own slider. */
	darkness: number
	/** How far the glass is lifted towards white, on its own slider. */
	brightness: number
	corner: number
	highlight: number
	border: number
	shadow: number
	/** The glass tint: 'auto' follows the colour preset, otherwise a hex colour. */
	veilColour: string
	/** The hairline's own colour: 'auto' follows the tint, otherwise a hex. */
	borderColour: string
	/** A photo used only inside the settings preview. */
	previewImage: string
	/** A photo painted behind the chat itself. */
	chatImage: string
	/** The reply banner's own glass. */
	reply: ReplySettings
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
	darkness: 10,
	brightness: 0,
	corner: 20,
	highlight: 30,
	border: 18,
	shadow: 30,
	veilColour: 'auto',
	borderColour: 'auto',
	previewImage: '',
	chatImage: '',
	reply: {
		strength: 55,
		opacity: 80,
		blur: 10,
		darkness: 10,
		brightness: 0,
		corner: 20,
		highlight: 30,
		border: 18,
		shadow: 30,
		veilColour: 'auto',
		borderColour: 'auto',
		image: '',
		previewImage: '',
	},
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

/** '#7AA2FF' or '7aa2ff' to '#7aa2ff', or null when it is not a hex colour. */
export const normaliseHex = (value: string): string | null => {
	const match = /^#?([0-9a-f]{6})$/i.exec(value.trim())
	return match ? `#${match[1].toLowerCase()}` : null
}

/** Hue (0-360), saturation and lightness (0-1) to a hex colour. */
export function hslToHex(hue: number, saturation: number, lightness: number) {
	const h = ((hue % 360) + 360) % 360
	const s = Math.min(1, Math.max(0, saturation))
	const l = Math.min(1, Math.max(0, lightness))
	const chroma = (1 - Math.abs(2 * l - 1)) * s
	const second = chroma * (1 - Math.abs(((h / 60) % 2) - 1))
	const shift = l - chroma / 2
	const parts: [number, number, number] =
		h < 60
			? [chroma, second, 0]
			: h < 120
				? [second, chroma, 0]
				: h < 180
					? [0, chroma, second]
					: h < 240
						? [0, second, chroma]
						: h < 300
							? [second, 0, chroma]
							: [chroma, 0, second]
	const hex = (value: number) =>
		Math.round((value + shift) * 255)
			.toString(16)
			.padStart(2, '0')
	return `#${hex(parts[0])}${hex(parts[1])}${hex(parts[2])}`
}

/** A hex colour back to hue, saturation and lightness, or null. */
export function hexToHsl(hex: string) {
	const rgb = hexToRgb(hex)
	if (!rgb) return null
	const [r, g, b] = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255]
	const max = Math.max(r, g, b)
	const min = Math.min(r, g, b)
	const lightness = (max + min) / 2
	const delta = max - min
	if (delta === 0) return { hue: 0, saturation: 0, lightness }
	const saturation = delta / (1 - Math.abs(2 * lightness - 1))
	const raw =
		max === r
			? ((g - b) / delta) % 6
			: max === g
				? (b - r) / delta + 2
				: (r - g) / delta + 4
	return {
		hue: (raw * 60 + 360) % 360,
		saturation: Math.min(1, Math.max(0, saturation)),
		lightness,
	}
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

/** The reply banner's own numbers, filled in from the defaults. */
export const replyFor = (settings: Settings): ReplySettings => ({
	...DefaultSettings.reply,
	...(settings.reply ?? {}),
})

/**
 * The reply banner's glass. It is the same glass the bar uses, built from the
 * reply screen's own numbers, so reply mode can be styled on its own.
 */
export function buildReplyGlass(settings: Settings): Glass {
	const reply = replyFor(settings)
	return buildGlass({
		...settings,
		strength: reply.strength,
		opacity: reply.opacity,
		blur: reply.blur,
		darkness: reply.darkness,
		brightness: reply.brightness,
		corner: reply.corner,
		highlight: reply.highlight,
		border: reply.border,
		shadow: reply.shadow,
		veilColour: reply.veilColour,
		borderColour: reply.borderColour,
	})
}

export interface Glass {
	/** The bar itself: tint, hairline border and drop shadow. */
	box: ViewStyle
	/** A full-size haze layer under the content, in the glass tint. */
	frost: ViewStyle
	/** A full-size dark layer under the content, on its own slider. */
	shade: ViewStyle
	/** A full-size white lift under the content, on its own slider. */
	lift: ViewStyle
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

/**
 * How present the glass is, 0 to 0.5: the alpha its tint is painted at. Every
 * other layer of the surface is scaled by this, so a bar whose Opacity is zero
 * paints nothing at all and the chat simply shows through it.
 */
export const glassPresence = (settings: Settings): number =>
	(clamp(settings.strength, 0, 100) / 100) *
	0.5 *
	(clamp(settings.opacity, 0, 100) / 100)

/** The Blur slider also smears the bar's own photo, the one real blur the platform gives us. */
export const photoBlur = (blur: number): number =>
	Math.round((clamp(blur, 0, 100) / 100) * 30)

export function buildGlass(settings: Settings): Glass {
	const tint = tintFor(settings)
	const strength = clamp(settings.strength, 0, 100) / 100
	const opacity = clamp(settings.opacity, 0, 100) / 100
	// Opacity owns every colour the glass puts on the surface: the tint, the
	// hairline, the sheen along the top edge and the line at the bottom. At zero
	// the surface carries no colour of its own at all. Darkness, Brightness and
	// Shadow stay on their own sliders, because they are not the glass's colour:
	// they darken, lift and cast a shadow whatever the tint is doing.
	// The sheen along the top edge and the hairline are the glass's own edges, so
	// they follow the same presence as everything else: a bar set to fully clear
	// has no edges either, and no faint line left where the glass used to be.
	const edge = Math.min(1, strength * opacity * 2)
	const highlightAlpha = (clamp(settings.highlight, 0, 100) / 100) * 0.45 * edge
	const borderAlpha = (clamp(settings.border, 0, 100) / 100) * 0.45 * edge
	const shadowAlpha = (clamp(settings.shadow, 0, 100) / 100) * 0.55
	// The haze is the glass's own thickness, so Strength owns it. Blur is not in
	// here at all: that slider only blurs the photos set behind the surfaces, so
	// moving it can not change the colour or the thickness of the glass.
	// The haze carries no hue of its own either: it is the tint's own brightness
	// with the colour taken out, so it fogs without reading as more colour.
	const tintLuma = Math.round(
		0.65 * (0.299 * tint[0] + 0.587 * tint[1] + 0.114 * tint[2]),
	)
	const hazeRgb: [number, number, number] = [tintLuma, tintLuma, tintLuma]
	// Every layer that paints the surface is scaled by how present the glass is,
	// which is Strength times Opacity. That is the same factor the tint's own
	// alpha comes from, so a bar whose tint resolves to zero alpha paints nothing
	// at all: no haze, no shade and no lift left behind. Before this, the haze
	// had a floor of its own, so a bar set to fully clear still came out grey,
	// which is not what the sliders say.
	const surface = strength * opacity
	const hazeAlpha = 0.24 * surface
	const shadeAlpha = 0.55 * (clamp(settings.darkness, 0, 100) / 100) * surface
	// Brightness is the opposite lever: a white lift, off at zero so the glass
	// only brightens when the slider is actually raised.
	const liftAlpha = 0.4 * (clamp(settings.brightness, 0, 100) / 100) * surface
	const radius = clamp(settings.corner, 0, 28)

	// The hairline has a colour of its own, and at zero it is gone: no width, no
	// colour and no line at the bottom, so nothing faint is left behind.
	const borderOn = clamp(settings.border, 0, 100) > 0
	const borderRgb =
		settings.borderColour && settings.borderColour !== 'auto'
			? (hexToRgb(settings.borderColour) ?? tint)
			: tint

	const box: ViewStyle = {
		backgroundColor: rgba(tint, strength * 0.5 * opacity),
		borderRadius: radius,
		borderWidth: borderOn ? 1 : 0,
		borderColor: borderOn ? rgba(borderRgb, borderAlpha) : 'transparent',
		boxShadow: `0px 10px 26px rgba(0, 0, 0, ${alpha(shadowAlpha).toFixed(3)})`,
	}

	// Android gives a plugin no way to blur what sits behind a view (Discord's
	// own blur view needs a target id, and the only view we could target holds
	// the bar itself), so Blur thickens the glass tint instead of washing the
	// bar out with white. The slider runs 0 to 100.
	const frost: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		borderRadius: Math.max(0, radius - 1),
		overflow: 'hidden',
		backgroundColor: rgba(hazeRgb, hazeAlpha),
	}

	const shade: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		borderRadius: Math.max(0, radius - 1),
		backgroundColor: `rgba(0, 0, 0, ${alpha(shadeAlpha).toFixed(3)})`,
	}

	const lift: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		borderRadius: Math.max(0, radius - 1),
		backgroundColor: `rgba(255, 255, 255, ${alpha(liftAlpha).toFixed(3)})`,
	}

	const veil: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		borderRadius: Math.max(0, radius - 1),
		backgroundColor: rgba(tint, Math.min(0.5, strength * 0.3 * opacity)),
	}

	const glow: ViewStyle = {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		height: Math.max(10, Math.round(radius * 0.9)),
		// The sheen along the top edge is the glass tint, never white.
		backgroundColor: rgba(tint, highlightAlpha * 0.35),
		borderTopLeftRadius: Math.max(0, radius - 1),
		borderTopRightRadius: Math.max(0, radius - 1),
	}

	const lip: ViewStyle = {
		position: 'absolute',
		left: Math.max(0, radius - 1),
		right: Math.max(0, radius - 1),
		bottom: 0,
		height: borderOn ? 1 : 0,
		backgroundColor: borderOn ? rgba(borderRgb, borderAlpha * 0.6) : 'transparent',
	}

	return { box, frost, shade, lift, veil, glow, lip }
}
