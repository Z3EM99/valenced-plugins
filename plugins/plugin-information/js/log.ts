/** The text behind Copy log: everything needed to see what the page is showing. */

import { rowStatus } from './row'
import { VERSION, type Settings } from './settings'
import type { Entry } from './data'

export function buildLog(input: {
	entries: Entry[]
	settings: Settings
	unknown: string[]
	diagnostics: string[]
	lookingUp: boolean
	error: string
}): string {
	const { entries, settings, unknown, diagnostics, lookingUp, error } = input
	const shown = [
		settings.showYear ? 'year' : '',
		settings.showMonth ? 'month' : '',
		settings.showDay ? 'day' : '',
		settings.showHour ? 'hour' : '',
		settings.showMinute ? 'minute' : '',
	].filter(Boolean)

	const lines = [
		`Plugins Information ${VERSION}`,
		`theme: ${settings.theme} · clock: ${settings.hour12 ? '12h' : '24h'} · shown: ${shown.join(', ') || 'nothing'}`,
		`row: ${rowStatus.state} · section: ${rowStatus.section}`,
		rowStatus.detail ? `section items: ${rowStatus.detail}` : '',
		`installed: ${entries.length}`,
	]

	for (const entry of entries) {
		const key = `${entry.id}@${entry.version}`
		const date = settings.dates?.[key] ?? 'no date'
		lines.push(
			`- ${entry.id} ${entry.version} ${entry.kind} repo=${entry.repo?.match(/^https?:\/\/([^/?#@]+)/)?.[1] ?? 'unknown'} date=${date}`,
		)
	}

	lines.push(`date lookup: ${lookingUp ? 'running' : 'finished'}`)
	if (diagnostics.length) lines.push(...diagnostics)
	if (unknown.length) lines.push(`no honest date: ${unknown.join(', ')}`)
	if (error) lines.push(`error: ${error}`)
	if (settings.lastError) lines.push(`last error: ${settings.lastError}`)

	return lines.join('\n')
}
