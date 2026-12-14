/** A language the font draws, with a sample written in it. */
export interface FontLanguage {
	/** The language's own name, in its own script. */
	native: string
	/** English name, shown small under it. */
	english: string
	/** One sentence, drawn in the font on the font's page. */
	sample: string
	/** Right to left, so the row and the sample align the right way. */
	rtl?: boolean
}

export interface FontFile {
	/** Path inside the plugin, from its root. */
	path: string
	weight: number
	/** Variable font axis values, such as `{ wght: 700 }`. */
	axes?: Record<string, number>
}

export interface FontDefinition {
	id: string
	/** The name the app shows. */
	name: string
	/** The real family the file comes from, so the source stays traceable. */
	family: string
	files: FontFile[]
	/** Draws Arabic itself, rather than falling back to the phone font. */
	arabic: boolean
	/** Everything the file really covers, checked against its glyph table. */
	languages: FontLanguage[]
}

const Arabic: FontLanguage = {
	native: 'العربية',
	english: 'Arabic',
	sample: 'أهلا بك، كيف حالك اليوم؟',
	rtl: true,
}

const Persian: FontLanguage = {
	native: 'فارسی',
	english: 'Persian',
	sample: 'سلام، حال شما چطور است؟',
	rtl: true,
}

const Urdu: FontLanguage = {
	native: 'اردو',
	english: 'Urdu',
	sample: 'آپ کیسے ہیں؟',
	rtl: true,
}

const English: FontLanguage = {
	native: 'English',
	english: 'English',
	sample: 'Hello, how are you today?',
}

const Spanish: FontLanguage = {
	native: 'Español',
	english: 'Spanish',
	sample: 'Hola, ¿cómo estás?',
}

const Russian: FontLanguage = {
	native: 'Русский',
	english: 'Russian',
	sample: 'Привет, как дела?',
}

const Vietnamese: FontLanguage = {
	native: 'Tiếng Việt',
	english: 'Vietnamese',
	sample: 'Xin chào, bạn khỏe không?',
}

const Turkish: FontLanguage = {
	native: 'Türkçe',
	english: 'Turkish',
	sample: 'Merhaba, nasılsın?',
}

/** The two on the front screen, the rest behind See more Fonts. */
export const FrontFontIds = ['calligraphy', 'classic-serif']

export const Fonts: FontDefinition[] = [
	{
		id: 'calligraphy',
		name: 'Calligraphy',
		family: 'Amiri',
		files: [
			{ path: 'assets/fonts/Amiri-Regular.ttf', weight: 400 },
			{ path: 'assets/fonts/Amiri-Bold.ttf', weight: 700 },
		],
		arabic: true,
		languages: [Arabic, Persian, Urdu, English, Spanish, Turkish],
	},
	{
		id: 'classic-serif',
		name: 'Classic Serif',
		family: 'Playfair Display',
		files: [
			{
				path: 'assets/fonts/PlayfairDisplay.ttf',
				weight: 400,
				axes: { wght: 400 },
			},
			{
				path: 'assets/fonts/PlayfairDisplay.ttf',
				weight: 700,
				axes: { wght: 700 },
			},
		],
		arabic: false,
		languages: [English, Spanish, Russian, Vietnamese, Turkish],
	},
	{
		id: 'classic-naskh',
		name: 'Classic Naskh',
		family: 'Noto Naskh Arabic',
		files: [
			{
				path: 'assets/fonts/NotoNaskhArabic.ttf',
				weight: 400,
				axes: { wght: 400 },
			},
			{
				path: 'assets/fonts/NotoNaskhArabic.ttf',
				weight: 700,
				axes: { wght: 700 },
			},
		],
		arabic: true,
		languages: [Arabic, Persian, Urdu, English, Spanish, Turkish],
	},
	{
		id: 'geometric-kufi',
		name: 'Geometric Kufi',
		family: 'Noto Kufi Arabic',
		files: [
			{
				path: 'assets/fonts/NotoKufiArabic.ttf',
				weight: 400,
				axes: { wght: 400 },
			},
			{
				path: 'assets/fonts/NotoKufiArabic.ttf',
				weight: 700,
				axes: { wght: 700 },
			},
		],
		arabic: true,
		languages: [Arabic, Persian, Urdu, English, Spanish, Turkish],
	},
	{
		id: 'rounded-sans',
		name: 'Rounded Sans',
		family: 'Poppins',
		files: [
			{ path: 'assets/fonts/Poppins-Regular.ttf', weight: 400 },
			{ path: 'assets/fonts/Poppins-Bold.ttf', weight: 700 },
		],
		arabic: false,
		languages: [English, Spanish, Turkish],
	},
	{
		id: 'sleek-sans',
		name: 'Sleek Sans',
		family: 'Outfit',
		files: [
			{ path: 'assets/fonts/Outfit.ttf', weight: 400, axes: { wght: 400 } },
			{ path: 'assets/fonts/Outfit.ttf', weight: 700, axes: { wght: 700 } },
		],
		arabic: false,
		languages: [English, Spanish, Turkish],
	},
]

export function fontById(id: string): FontDefinition | undefined {
	return Fonts.find(font => font.id === id)
}

/** Every language this plugin can recognise in a pack's description. */
export const LanguageTokens: [string, FontLanguage][] = [
	['العربية', Arabic],
	['فارسی', Persian],
	['اردو', Urdu],
	['English', English],
	['Español', Spanish],
	['Русский', Russian],
	['Tiếng Việt', Vietnamese],
	['Türkçe', Turkish],
]
