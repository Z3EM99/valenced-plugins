/** Turns a release time into the two lines a row shows. */

import type { Settings } from './settings'

const Months = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec',
]

export interface When {
	date: string
	time: string
	unknown: boolean
}

const pad = (value: number) => String(value).padStart(2, '0')

const hour12 = (hours: number) => (hours % 12 === 0 ? 12 : hours % 12)

/** The date and time lines, honouring every switch on the settings page. */
export function whenOf(iso: string | undefined, settings: Settings): When {
	if (!iso) return { date: 'Date unknown', time: '', unknown: true }

	const at = new Date(iso)
	if (Number.isNaN(at.getTime())) {
		return { date: 'Date unknown', time: '', unknown: true }
	}

	const date: string[] = []
	if (settings.showYear) date.push(String(at.getFullYear()))
	if (settings.showMonth) date.push(settings.monthAsNumber ? pad(at.getMonth() + 1) : Months[at.getMonth()] ?? '')
	if (settings.showDay) date.push(pad(at.getDate()))

	const hours = at.getHours()
	const minutes = pad(at.getMinutes())

	let time = ''
	if (settings.showHour && settings.showMinute) {
		time = settings.hour12
			? `${hour12(hours)}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`
			: `${pad(hours)}:${minutes}`
	} else if (settings.showHour) {
		time = settings.hour12
			? `${hour12(hours)} ${hours < 12 ? 'AM' : 'PM'}`
			: pad(hours)
	} else if (settings.showMinute) {
		time = `:${minutes}`
	}

	return { date: date.filter(Boolean).join(' '), time, unknown: false }
}
