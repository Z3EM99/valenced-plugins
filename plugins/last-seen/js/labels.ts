/*
 * Part of Last Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

/** Arabic-Indic digits, so the line reads the way the mock does. */
const DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩']
const MONTHS = [
	'يناير',
	'فبراير',
	'مارس',
	'أبريل',
	'مايو',
	'يونيو',
	'يوليو',
	'أغسطس',
	'سبتمبر',
	'أكتوبر',
	'نوفمبر',
	'ديسمبر',
]

const arabic = (value: string): string =>
	value.replace(/\d/g, digit => DIGITS[Number(digit)] ?? digit)

/** 9:40 م */
export function clock(ms: number): string {
	const date = new Date(ms)
	const hours = date.getHours()
	const minutes = date.getMinutes()
	const hour = hours % 12 || 12
	const suffix = hours < 12 ? 'ص' : 'م'
	return `${arabic(String(hour))}:${arabic(String(minutes).padStart(2, '0'))} ${suffix}`
}

const startOfDay = (ms: number): number => {
	const date = new Date(ms)
	date.setHours(0, 0, 0, 0)
	return date.getTime()
}

/** النهاردة / امبارح / ١٥ ديسمبر */
export function day(ms: number): string {
	const days = Math.round((startOfDay(Date.now()) - startOfDay(ms)) / 86_400_000)
	if (days <= 0) return 'النهاردة'
	if (days === 1) return 'امبارح'
	const date = new Date(ms)
	return `${arabic(String(date.getDate()))} ${MONTHS[date.getMonth()]}`
}

/** The same day, said only when it is not today. */
const shortDay = (ms: number): string => {
	const words = day(ms)
	return words === 'النهاردة' ? '' : `${words} `
}

/** The DM header and the DM list: "آخر ظهور ٩:٤٠ م". */
export function shortLabel(ms: number): string {
	return `آخر ظهور ${shortDay(ms)}${clock(ms)}`
}

/** The strip and the profile: "آخر ظهور: ٩:٤٠ م النهاردة". */
export function longLabel(ms: number): string {
	return `آخر ظهور: ${clock(ms)} ${day(ms)}`
}

export const ONLINE_LABEL = 'متاح دلوقتي'
