/** The text behind Copy log: everything needed to see what the plugin is doing. */

import { VERSION, type Settings } from './settings'
import type { Entry } from './native'
import { getStartError } from './store'
import { status } from './updater'

export function clockTime(at: number, hour12: boolean): string {
	const date = new Date(at)
	const minutes = String(date.getMinutes()).padStart(2, '0')
	const hours = date.getHours()
	if (!hour12) return `${String(hours).padStart(2, '0')}:${minutes}`
	return `${hours % 12 || 12}:${minutes} ${hours >= 12 ? 'PM' : 'AM'}`
}

export function ago(at: number | null): string {
	if (!at) return 'not yet'
	const minutes = Math.max(0, Math.round((Date.now() - at) / 60000))
	if (minutes < 1) return 'just now'
	if (minutes < 60) return `${minutes} min ago`
	const hours = Math.round(minutes / 60)
	if (hours < 24) return `${hours} hr ago`
	return `${Math.round(hours / 24)} days ago`
}

export function buildLog(input: {
	entries: Entry[]
	settings: Settings
	result?: string
	storageError?: string
}): string {
	const { entries, settings, result, storageError } = input
	const lines = [
		`Auto Update ${VERSION}`,
		`auto update: ${settings.enabled ? 'on' : 'off'} · reload: ${settings.autoReload ? 'on' : 'off'} · clock: ${settings.hour12 ? '12h' : '24h'}`,
		`checked: ${ago(settings.lastCheck)} · ${status.checking ? 'checking now' : 'idle'}`,
		settings.lastReload
			? `last reload: ${settings.lastReload.name} ${settings.lastReload.version} at ${clockTime(settings.lastReload.at, false)}`
			: 'last reload: nothing yet',
		`blacklisted: ${settings.blacklist.length} (${settings.blacklist.join(', ') || 'none'})`,
		`paused by this plugin: ${settings.held.join(', ') || 'none'}`,
		`reloaded for: ${settings.reloaded.join(' | ') || 'nothing yet'}`,
		`installed: ${entries.length}`,
	]

	for (const entry of entries) {
		const host = entry.repo?.match(/^https?:\/\/([^/?#@]+)/)?.[1] ?? 'sideloaded'
		const paused = entry.held ? ' · paused' : ''
		const pending = entry.pending ? ` · waiting ${entry.pending}` : ''
		lines.push(
			`- ${entry.id} ${entry.version} ${entry.kind} ${host}${paused}${pending}`,
		)
	}

	if (result) lines.push(`last check: ${result}`)
	if (status.error) lines.push(`error: ${status.error}`)
	if (settings.lastError) lines.push(`last error: ${settings.lastError}`)
	if (storageError) lines.push(`storage: ${storageError}`)
	const startError = getStartError()
	if (startError) lines.push(`start: ${startError}`)

	return lines.join('\n')
}
