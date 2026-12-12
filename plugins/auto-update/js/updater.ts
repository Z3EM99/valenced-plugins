/**
 * The part that does the work: keep the blacklist applied, ask Valenced for
 * updates, install what it finds, and reload once when something landed.
 *
 * One reload per version: the set of versions waiting on disk is written down
 * before reloading, so a reload that does not take can never turn into a loop.
 */

import { reloadApp } from '@valenced/modules/native/app'
import {
	install,
	listInstalled,
	listUpdates,
	planInstall,
	refreshRepos,
	setHeld,
	type Entry,
} from './native'
import { getSettings, updateSettings } from './store'
import type { Settings } from './settings'

/** How often the repositories are asked again while Discord stays open. */
const CHECK_EVERY = 15 * 60 * 1000
/** The first check waits for the app to settle after a reload. */
const FIRST_CHECK = 20 * 1000
/** Two reloads never happen closer together than this. */
const RELOAD_COOLDOWN = 3 * 60 * 1000
/** Time for the toast and the write to settle before the app restarts. */
const RELOAD_DELAY = 1500

export const status = {
	checking: false,
	installing: false,
	lastCheck: 0,
	lastResult: '',
	error: '',
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}

/** Starts the loop. The returned function stops it. */
export function startUpdater(): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined
	let stopped = false

	const tick = () => {
		if (stopped) return
		void check()
			.catch(() => {})
			.then(() => {
				if (!stopped) timer = setTimeout(tick, CHECK_EVERY)
			})
	}

	timer = setTimeout(tick, FIRST_CHECK)

	return () => {
		stopped = true
		if (timer) clearTimeout(timer)
	}
}

/**
 * Makes the app's own update holds match the blacklist.
 *
 * A blacklisted plugin has to be held in Valenced itself, or the app's own
 * hourly check would update it anyway. Only holds this plugin set are ever
 * released, so a plugin he paused by hand stays paused.
 */
export async function syncHolds(current?: Settings): Promise<void> {
	const settings = current ?? getSettings()
	try {
		const installed = await listInstalled()
		const ours = new Set(settings.held)
		const next = new Set(ours)

		for (const entry of installed) {
			const wanted = settings.blacklist.includes(entry.id)
			if (wanted && !entry.held) {
				await setHeld(entry.id, true)
				next.add(entry.id)
			} else if (!wanted && entry.held && ours.has(entry.id)) {
				await setHeld(entry.id, false)
				next.delete(entry.id)
			}
		}

		for (const id of [...next]) {
			if (!installed.some(entry => entry.id === id)) next.delete(id)
		}

		const before = settings.held
		const after = [...next]
		const changed =
			before.length !== after.length || after.some(id => !before.includes(id))
		if (changed) await updateSettings({ held: after })
	} catch (error) {
		status.error = `the blacklist could not be applied: ${messageOf(error)}`
	}
}

/**
 * One pass: holds, refresh, list, install, and the reload decision.
 * Returns a short line about what happened, for the page and Copy log.
 */
export async function check(): Promise<string> {
	if (status.checking) return 'a check is already running'
	const settings = getSettings()
	status.checking = true
	status.error = ''

	try {
		await syncHolds()

		if (settings.enabled) {
			const errors = await refreshRepos()
			if (errors.length) {
				status.error = `${errors.length} repositories could not be refreshed`
			}

			const updates = await listUpdates()
			const wanted = updates.filter(
				update => !update.blocker && !settings.blacklist.includes(update.id),
			)

			if (wanted.length) {
				status.installing = true
				try {
					for (const update of wanted) {
						try {
							const plan = await planInstall(update.id)
							await install(plan)
						} catch (error) {
							status.error = `${update.id}: ${messageOf(error)}`
						}
					}
				} finally {
					status.installing = false
				}
			}
		}

		const installed: Entry[] = await listInstalled()
		const waiting = installed.filter(entry => entry.pending)
		const at = Date.now()

		status.lastCheck = at
		await updateSettings({ lastCheck: at })

		if (!waiting.length) {
			status.lastResult = 'nothing waiting'
			return status.lastResult
		}

		const key = waiting
			.map(entry => `${entry.id}@${entry.pending}`)
			.sort()
			.join(',')

		if (!settings.autoReload) {
			status.lastResult = `${waiting.length} waiting for a reload`
			return status.lastResult
		}

		const since = settings.lastReload?.at ?? 0
		if (settings.reloaded.includes(key) || at - since < RELOAD_COOLDOWN) {
			status.lastResult = 'waiting for the next manual reload'
			return status.lastResult
		}

		const first = waiting[0]
		await updateSettings({
			lastReload: {
				id: first.id,
				name: first.name,
				version: first.pending ?? '',
				at,
			},
			reloaded: [...settings.reloaded, key].slice(-20),
		})

		status.lastResult = `reloading for ${first.name} ${first.pending}`
		setTimeout(() => {
			try {
				reloadApp()
			} catch {}
		}, RELOAD_DELAY)

		return status.lastResult
	} catch (error) {
		status.error = messageOf(error)
		await updateSettings({ lastError: status.error })
		return status.error
	} finally {
		status.checking = false
	}
}

/** Reloads the app now, from the page button. */
export function reloadNow() {
	reloadApp()
}
