/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Days and snowflakes. A snowflake is the message's send time in milliseconds
 * since Discord's epoch, shifted left 22 bits, so a request for the messages
 * after a given midnight needs nothing but arithmetic on the phone: no search
 * index, no paging, no "around" guessing.
 */

/** 2015-01-01T00:00:00Z, the millisecond Discord's snowflakes count from. */
const DISCORD_EPOCH = 1420070400000

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December',
]

/**
 * The device's local midnight for the day that holds this time.
 *
 * Built from the calendar's own year, month and day rather than by clearing the
 * clock, because one day a year Egypt's clocks jump from 23:59 to 01:00 and
 * that day has no midnight at all: asking for it directly returns the first
 * hour the day does have, which is what "the start of the day" means there.
 */
export function startOfDay(ms: number): number {
	const date = new Date(ms)
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** The start of the day that is that many days later or earlier. */
export function addDays(ms: number, days: number): number {
	const date = new Date(ms)
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime()
}

/** `YYYY-MM-DD` in local time, for keying a day. */
export function dayKey(ms: number): string {
	const date = new Date(ms)
	const month = `${date.getMonth() + 1}`.padStart(2, '0')
	const day = `${date.getDate()}`.padStart(2, '0')
	return `${date.getFullYear()}-${month}-${day}`
}

/** `Sat, Dec 26, 2026`. */
export function formatDay(ms: number): string {
	const date = new Date(ms)
	return `${WEEKDAY_LABELS[date.getDay()]}, ${MONTHS[date.getMonth()].slice(0, 3)} ${date.getDate()}, ${date.getFullYear()}`
}

/** `December 2026`. */
export function formatMonth(year: number, month: number): string {
	return `${MONTHS[month]} ${year}`
}

/**
 * The snowflake of the first millisecond after `ms`. BigInt is exact, which
 * matters: the number is around 2^60, far past what a double can hold.
 */
export function snowflakeFor(ms: number): string {
	try {
		return ((BigInt(Math.trunc(ms)) - BigInt(DISCORD_EPOCH)) << 22n).toString()
	} catch {
		// No BigInt on this engine: the same sum in doubles is a few hundred
		// microseconds out, which no message boundary can land inside.
		return Math.trunc((ms - DISCORD_EPOCH) * 2 ** 22).toString()
	}
}

/** The send time a snowflake carries. */
export function timeOfSnowflake(id: string): number {
	try {
		return Number((BigInt(id) >> 22n) + BigInt(DISCORD_EPOCH))
	} catch {
		return Number(id) / 2 ** 22 + DISCORD_EPOCH
	}
}

export interface MonthGrid {
	year: number
	month: number
	/** How many blank cells come before the 1st. */
	offset: number
	/** How many days the month has. */
	days: number
}

/** How many days a month has, leap years included. */
export function daysInMonth(year: number, month: number): number {
	// Day 0 of the next month is the last day of this one.
	return new Date(year, month + 1, 0).getDate()
}

export function monthGrid(year: number, month: number, weekStart: number): MonthGrid {
	const firstWeekday = new Date(year, month, 1).getDay()
	// The last day of the month is day 0 of the next one.
	const days = new Date(year, month + 1, 0).getDate()
	return {
		year,
		month,
		offset: (firstWeekday - weekStart + 7) % 7,
		days,
	}
}

/** The weekday numbers in the order the grid draws them. */
export function weekdayOrder(weekStart: number): number[] {
	return Array.from({ length: 7 }, (_, index) => (weekStart + index) % 7)
}
