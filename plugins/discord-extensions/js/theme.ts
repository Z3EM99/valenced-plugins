/**
 * The catalogue draws its own surfaces, so it carries its own colours: near
 * black behind, one raised card for the search field and one for the list.
 * They stay put whatever theme the app is on, the way his other plugin screens
 * are.
 */
export const palette = {
	backdrop: '#08080a',
	card: '#131317',
	cardSoft: '#0d0d11',
	line: '#22222a',
	text: '#d5d6da',
	strong: '#f4f5f7',
	muted: '#82838b',
	accent: '#f04a4a',
	onAccent: '#ffffff',
	chip: '#1c1c22',
}

export const metrics = {
	pad: 16,
	radius: 16,
	chipRadius: 8,
}
