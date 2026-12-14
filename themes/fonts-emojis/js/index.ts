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
	// Arabic first, so every pack that draws Arabic sits together.
	{
		id: 'naskh',
		name: 'Classic Naskh',
		description: 'Noto Naskh Arabic · العربية · English — مرحبًا · Hello',
		variable: 'assets/fonts/NotoNaskhArabic.ttf',
		arabic: true,
		weights: { 400: 400, 500: 500, 600: 600, 700: 700, 800: 700, 900: 700 },
	},
	{
		id: 'calligraphy',
		name: 'Calligraphy',
		description: 'Amiri · العربية · English — مرحبًا · Hello',
		statics: {
			400: 'assets/fonts/Amiri-Regular.ttf',
			700: 'assets/fonts/Amiri-Bold.ttf',
		},
		arabic: true,
	},
	{
		id: 'kufi',
		name: 'Geometric Kufi',
		description: 'Noto Kufi Arabic · العربية · English — مرحبًا · Hello',
		variable: 'assets/fonts/NotoKufiArabic.ttf',
		arabic: true,
	},
	{
		id: 'arabic-sans',
		name: 'Arabic Sans',
		description: 'Noto Sans Arabic · العربية · English — مرحبًا · Hello',
		variable: 'assets/fonts/NotoSansArabic.ttf',
		arabic: true,
	},
	{
		id: 'reading-sans',
		name: 'Reading Sans',
		description: `Readex Pro · العربية · English · ${Vietnamese} — مرحبًا · Hello · Xin chào`,
		variable: 'assets/fonts/ReadexPro.ttf',
		arabic: true,
		weights: { 400: 400, 500: 500, 600: 600, 700: 700, 800: 700, 900: 700 },
	},
	{
		id: 'geometric-sans',
		name: 'Geometric Sans',
		description: `Alexandria · العربية · English · ${Vietnamese} — مرحبًا · Hello · Xin chào`,
		variable: 'assets/fonts/Alexandria.ttf',
		arabic: true,
	},
	{
		id: 'modern-sans',
		name: 'Modern Sans',
		description: 'Tajawal · العربية · English — مرحبًا · Hello',
		statics: {
			400: 'assets/fonts/Tajawal-Regular.ttf',
			700: 'assets/fonts/Tajawal-Bold.ttf',
		},
		arabic: true,
	},
	{
		id: 'clean-sans',
		name: 'Clean Sans',
		description: 'Almarai · العربية · English — مرحبًا · Hello',
		statics: {
			400: 'assets/fonts/Almarai-Regular.ttf',
			700: 'assets/fonts/Almarai-Bold.ttf',
		},
		arabic: true,
	},
	{
		id: 'plex-arabic',
		name: 'Plex Arabic',
		description: 'IBM Plex Sans Arabic · العربية · English — مرحبًا · Hello',
		statics: {
			400: 'assets/fonts/IBMPlexSansArabic-Regular.ttf',
			700: 'assets/fonts/IBMPlexSansArabic-Bold.ttf',
		},
		arabic: true,
	},
	{
		id: 'elegant-display',
		name: 'Elegant Display',
		description: `El Messiri · العربية · English · ${Slavic} — مرحبًا · Hello · Привет`,
		variable: 'assets/fonts/ElMessiri.ttf',
		arabic: true,
		weights: { 400: 400, 500: 500, 600: 600, 700: 700, 800: 700, 900: 700 },
	},
	{
		id: 'cairo',
		name: 'Cairo',
		description: 'Cairo · العربية · English · Español — مرحبًا · Hello · Hola',
		variable: 'assets/fonts/Cairo.ttf',
		slant: true,
		arabic: true,
	},
	{
		id: 'aref-ruqaa',
		name: 'Ornate Serif',
		description: 'Aref Ruqaa · العربية · English — مرحبًا · Hello',
		statics: {
			400: 'assets/fonts/ArefRuqaa-Regular.ttf',
			700: 'assets/fonts/ArefRuqaa-Bold.ttf',
		},
		arabic: true,
	},
	// Latin-only packs. Arabic in these falls back to the system font.
	{
		id: 'rounded-sans',
		name: 'Rounded Sans',
		description: `Poppins · ${Latin} — Hello · Hola`,
		statics: {
			400: 'assets/fonts/Poppins-Regular.ttf',
			600: 'assets/fonts/Poppins-SemiBold.ttf',
			700: 'assets/fonts/Poppins-Bold.ttf',
		},
	},
	{
		id: 'classic-serif',
		name: 'Classic Serif',
		description: `Playfair Display · ${Latin} · ${Slavic} · ${Vietnamese} — Hello · Hola · Привет · Xin chào`,
		variable: 'assets/fonts/PlayfairDisplay.ttf',
	},
	{
		id: 'reading-serif',
		name: 'Reading Serif',
		description: `Lora · ${Latin} · ${Slavic} · ${Vietnamese} — Hello · Hola · Привет · Xin chào`,
		variable: 'assets/fonts/Lora.ttf',
		weights: { 400: 400, 500: 500, 600: 600, 700: 700, 800: 700, 900: 700 },
	},
	{
		id: 'headline-condensed',
		name: 'Headline Condensed',
		description: `Oswald · ${Latin} · ${Slavic} · ${Vietnamese} — Hello · Hola · Привет · Xin chào`,
		variable: 'assets/fonts/Oswald.ttf',
		weights: { 400: 400, 500: 500, 600: 600, 700: 700, 800: 700, 900: 700 },
	},
	{
		id: 'bold-display',
		name: 'Bold Display',
		description: `Bebas Neue · ${Latin} — Hello · Hola`,
		statics: { 400: 'assets/fonts/BebasNeue-Regular.ttf' },
	},
	{
		id: 'modern-grotesk',
		name: 'Modern Grotesk',
		description: `Space Grotesk · ${Latin} · ${Vietnamese} — Hello · Hola · Xin chào`,
		variable: 'assets/fonts/SpaceGrotesk.ttf',
		weights: { 400: 400, 500: 500, 600: 600, 700: 700, 800: 700, 900: 700 },
	},
	{
		id: 'sleek-sans',
		name: 'Sleek Sans',
		description: `Outfit · ${Latin} — Hello · Hola`,
		variable: 'assets/fonts/Outfit.ttf',
	},
	{
		id: 'montserrat',
		name: 'Montserrat',
		description: `Montserrat · ${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/Montserrat.ttf',
	},
	{
		id: 'nunito',
		name: 'Nunito',
		description: `Nunito · ${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/Nunito.ttf',
	},
	{
		id: 'comfortaa',
		name: 'Comfortaa',
		description: `Comfortaa · ${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/Comfortaa.ttf',
	},
	{
		id: 'caveat',
		name: 'Caveat',
		description: `Caveat · ${Latin} · ${Slavic} — Hello · Hola · Привет`,
		variable: 'assets/fonts/Caveat.ttf',
	},
	{
		id: 'lobster',
		name: 'Lobster',
		description: `Lobster · ${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		statics: { 400: 'assets/fonts/Lobster-Regular.ttf' },
	},
	{
		id: 'monocraft',
		name: 'Monocraft',
		description: `Monocraft · English · ${Slavic} · ${Greek} — Hello · Привет · Γειά`,
		statics: {
			400: 'assets/fonts/Monocraft-Regular.ttf',
			700: 'assets/fonts/Monocraft-Bold.ttf',
		},
	},
	{
		id: 'light',
		name: 'Light',
		description: `Inter · ${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/Inter.ttf',
		// Sits one step below every weight Discord asks for, so it reads light throughout.
		weights: { 400: 300, 500: 350, 600: 400, 700: 500, 800: 600, 900: 700 },
	},
	{
		id: 'condensed',
		name: 'Condensed',
		description: `Roboto Condensed · ${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/RobotoCondensed.ttf',
	},
	{
		id: 'serif',
		name: 'Serif',
		description: `Noto Serif · ${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
		variable: 'assets/fonts/NotoSerif.ttf',
	},
	{
		id: 'monospace',
		name: 'Monospace',
		description: `JetBrains Mono · ${Latin} · ${Slavic} · ${Greek} · ${Vietnamese} — Hello · Hola · Привет · Γειά · Xin chào`,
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
