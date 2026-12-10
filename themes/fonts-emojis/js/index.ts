/// <reference types="@valenced/themes-api" />

import type { FontVariant } from '@valenced/themes-api/types'

/** Discord asks for a font family per style, the style being part of the name. */
const Styles: [string, number][] = [
	['Normal', 400],
	['Regular', 400],
	['Medium', 500],
	['SemiBold', 600],
	['Semibold', 600],
	['Bold', 700],
	['ExtraBold', 800],
	['Black', 900],
]

/** Every language a pack covers, then a sample in each of them. */
const Latin = 'English · Español'
const Slavic = 'Русский'
const Greek = 'Ελληνικά'
const Vietnamese = 'Tiếng Việt'

interface Font {
	id: string
	name: string
	description: string
	/** One variable font covering every weight. */
	variable?: string
	/** Static files by weight, for fonts that ship no axis. */
	statics?: Record<number, string>
	/** Has a real italic axis, so italics can be slanted instead of synthesised. */
	slant?: boolean
	/** Also replaces Discord's Noto Sans, which it falls back to for Arabic. */
	arabic?: boolean
	/** Axis weight per requested style weight, for packs that sit off the normal scale. */
	weights?: Record<number, number>
}

const fonts: Font[] = [
	{
		id: 'cairo',
		name: 'Cairo',
		description: 'العربية · English · Español — مرحبًا · Hello · Hola',
		variable: 'assets/fonts/Cairo.ttf',
		slant: true,
		arabic: true,
	},
	{
		id: 'aref-ruqaa',
		name: 'Aref Ruqaa',
		description: 'العربية · English — مرحبًا · Hello',
		statics: {
			400: 'assets/fonts/ArefRuqaa-Regular.ttf',
			700: 'assets/fonts/ArefRuqaa-Bold.ttf',
		},
		arabic: true,
	},
	{
		id: 'montserrat',
		name: 'Montserrat',
		description: `${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/Montserrat.ttf',
	},
	{
		id: 'nunito',
		name: 'Nunito',
		description: `${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/Nunito.ttf',
	},
	{
		id: 'comfortaa',
		name: 'Comfortaa',
		description: `${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/Comfortaa.ttf',
	},
	{
		id: 'caveat',
		name: 'Caveat',
		description: `${Latin} · ${Slavic} — Hello · Hola · Привет`,
		variable: 'assets/fonts/Caveat.ttf',
	},
	{
		id: 'lobster',
		name: 'Lobster',
		description: `${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		statics: { 400: 'assets/fonts/Lobster-Regular.ttf' },
	},
	{
		id: 'monocraft',
		name: 'Monocraft',
		description: `English · ${Slavic} · ${Greek} — Hello · Привет · Γειά`,
		statics: {
			400: 'assets/fonts/Monocraft-Regular.ttf',
			700: 'assets/fonts/Monocraft-Bold.ttf',
		},
	},
	{
		id: 'light',
		name: 'Light',
		description: `${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào — العربية falls back`,
		variable: 'assets/fonts/Inter.ttf',
		// Sits one step below every weight Discord asks for, so it reads light throughout.
		weights: { 400: 300, 500: 350, 600: 400, 700: 500, 800: 600, 900: 700 },
	},
	{
		id: 'condensed',
		name: 'Condensed',
		description: `${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào — العربية falls back`,
		variable: 'assets/fonts/RobotoCondensed.ttf',
	},
	{
		id: 'serif',
		name: 'Serif',
		description: `${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào — العربية falls back`,
		variable: 'assets/fonts/NotoSerif.ttf',
	},
	{
		id: 'monospace',
		name: 'Monospace',
		description: `${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào — العربية falls back`,
		variable: 'assets/fonts/JetBrainsMono.ttf',
	},
	{
		id: 'system',
		name: 'System font',
		description: "The phone's own font — مرحبًا · Hello · Привет",
		variable: 'system-ui',
		arabic: true,
	},
]

/** Variants for one weight: the file at that weight, upright and italic. */
function variantsOf(font: Font, weight: number): FontVariant[] {
	const axis = font.weights?.[weight] ?? weight

	if (font.variable) {
		const path = font.variable
		return [
			{ path, weight, axes: { wght: axis } },
			{
				path,
				weight,
				italic: true,
				axes: font.slant ? { wght: axis, slnt: -10 } : { wght: axis },
			},
		]
	}

	const statics = font.statics ?? {}
	// A font without a bold file keeps its regular one; Android synthesises the weight.
	const path = statics[weight] ?? statics[weight >= 700 ? 700 : 400] ?? ''
	return [{ path, weight }]
}

function familiesOf(font: Font): Record<string, FontVariant[]> {
	const prefixes = font.arabic ? ['ggsans', 'NotoSans'] : ['ggsans']
	const families: Record<string, FontVariant[]> = {}

	for (const prefix of prefixes) {
		families[prefix] = variantsOf(font, 400)
		for (const [style, weight] of Styles)
			families[`${prefix}-${style}`] = variantsOf(font, weight)
	}

	return families
}

export default plugin({
	preInit({ themes }) {
		themes.registerGroup('z3em', {
			name: 'Z3EM',
			description: 'Fonts and emoji by Z3EM_EGY',
		})

		for (const font of fonts)
			themes.registerFontPack('z3em', font.id, {
				name: font.name,
				description: font.description,
				families: familiesOf(font),
			})

		themes.registerEmojiPack('z3em', 'noto-color-emoji', {
			name: 'Noto Color Emoji',
			description:
				"Google's Noto emoji, drawn over Discord's Twemoji images.",
			font: 'assets/emoji/NotoColorEmoji.ttf',
		})

		themes.registerEmojiPack('z3em', 'twemoji', {
			name: 'Twemoji',
			description: "Twitter's Twemoji, the set Discord already draws with.",
			font: 'assets/emoji/Twemoji.Mozilla.ttf',
		})

		themes.registerEmojiPack('z3em', 'blobmoji', {
			name: 'Blobmoji',
			description: "Google's blob emoji, drawn over Discord's Twemoji images.",
			font: 'assets/emoji/Blobmoji.ttf',
		})

		themes.registerEmojiPack('z3em', 'openmoji', {
			name: 'OpenMoji',
			description: "OpenMoji, the open-source emoji set, drawn over Discord's Twemoji images.",
			font: 'assets/emoji/OpenMoji-color-cbdt.ttf',
		})

		themes.registerEmojiPack('z3em', 'fluent-emoji', {
			name: 'Fluent Emoji',
			description: "Microsoft's Fluent Emoji, drawn over Discord's Twemoji images.",
			font: 'assets/emoji/FluentEmoji.ttf',
		})
	},
})
