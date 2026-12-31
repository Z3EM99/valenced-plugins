/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Checking, updating, removing and the one reload. The check reads the same
 * lists the app's own update page reads; the update writes the new version to
 * disk through Valenced's install plan, and the reload is the app's own.
 */
import { AlertActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { createElement, Fragment } from 'react'
import * as api from './api'
import { closeDialog, dialogAvailable, openDialog } from './dialog'
import { makeLive } from './late'
import { log, noteError, toast } from './log'
import { settings } from './store'

export interface State {
	items: api.Update[]
	checking: boolean
	checkedAt: number
	lastError?: string
}

let state: State = { items: [], checking: false, checkedAt: 0 }
const listeners = new Set<() => void>()

function set(patch: Partial<State>): void {
	state = { ...state, ...patch }
	for (const listener of [...listeners]) listener()
}

export const getState = (): State => state
export const count = (): number => state.items.length

export function subscribe(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

function modal(
	title: string,
	content: string,
	buttons: Array<{ key: string; text: string; variant?: string; onPress?: () => void } | null>,
): void {
	// Read here, not while the script loads: a client that is not ready yet must not break it.
	const { AlertModal, AlertActionButton, Text } = (Design ?? {}) as any
	if (!AlertModal || !AlertActionButton) return
	try {
		AlertActionCreators.openAlert(
			`com.z3em99.plugin-manager.${title}`,
			createElement(AlertModal, {
				title,
				content: createElement(Text, { color: 'text-default' }, content),
				actions: createElement(
					Fragment,
					null,
					...buttons.filter(Boolean).map(button =>
						createElement(AlertActionButton, {
							key: (button as any).key,
							text: (button as any).text,
							variant: (button as any).variant ?? 'secondary',
							onPress: (button as any).onPress,
						}),
					),
				),
			}),
		)
	} catch (error) {
		noteError('dialog', error)
	}
}

function label(update: api.Update, names: Map<string, string>): string {
	const name = names.get(update.id) ?? update.id
	const from = update.installed ? `${update.installed} -> ` : ''
	return `${name} ${from}${update.available ?? ''}`.trim()
}

async function names(): Promise<Map<string, string>> {
	try {
		const list = await api.installed()
		return new Map(list.map(plugin => [plugin.id, plugin.name]))
	} catch {
		return new Map()
	}
}

/** Checks every repository the app has, then counts what is newer than what is installed. */
export async function check(show: boolean): Promise<number> {
	if (state.checking) return state.items.length
	set({ checking: true })

	try {
		// One round of requests, not one per repository in turn: refresh every repository and
		// read the installed list at the same time, then ask every repository for its updates at
		// the same time. On 74 installed plugins and several repositories this is the difference
		// between a few seconds and a flash.
		const added = await api.repos().catch(() => [] as api.Repo[])
		const wanted = added.filter(item => item.enabled && !item.internal)
		const [, installed] = await Promise.all([
			Promise.all(wanted.map(repo => api.refreshRepo(repo.url).catch(() => {}))),
			api.installed().catch(() => [] as api.Installed[]),
		])

		const envelope = await api.usesEnvelope().catch(() => false)
		const found = envelope ? await api.listUpdates() : await api.listUpdatesFor(added)
		const have = new Set(installed.map(plugin => plugin.id))
		const items = found.filter(update => have.has(update.id) && !update.blocker)

		set({ items, checking: false, checkedAt: Date.now(), lastError: undefined })
		log(`checked: ${items.length} update(s) among ${have.size} installed plugins`)

		if (show) {
			if (items.length) showUpdates()
			else toast('Everything is up to date')
		}
		return items.length
	} catch (error) {
		noteError('check for updates', error)
		set({
			checking: false,
			lastError: (error as { message?: string })?.message ?? String(error),
		})
		if (show) toast('Could not check for updates')
		return state.items.length
	}
}

/** The names of the installed plugins, so a row says a name and not an id. */
async function nameOf(id: string, map: Map<string, string>): Promise<string> {
	if (map.has(id)) return map.get(id) as string
	const fresh = await names()
	return fresh.get(id) ?? id
}

/** "1.0.0 -> 1.1.0", or just the new version when the old one is not known. */
function versions(update: api.Update): string {
	const from = update.installed ? `${update.installed} -> ` : ''
	return `${from}${update.available ?? 'a new version'}`
}

/**
 * What Check now shows: one line per plugin that has an update, name and both versions.
 * Nothing is installed from here; this is the list.
 */
export function showUpdates(): void {
	const items = state.items
	if (!items.length) {
		toast('Everything is up to date')
		return
	}
	void names().then(map => {
		const lines = items.map(
			(update, index) => `${index + 1}. ${map.get(update.id) ?? update.id}   ${versions(update)}`,
		)
		const primary = { text: items.length === 1 ? 'Install it' : `Install all ${items.length}`, onPress: () => void runUpdates(items, map) }
		if (dialogAvailable()) {
			openDialog({
				title: items.length === 1 ? '1 update available' : `${items.length} updates available`,
				lines,
				note: 'Nothing is downloaded yet.',
				primary,
				secondary: { text: 'Close' },
			})
			return
		}
		modal(
			items.length === 1 ? '1 update available' : `${items.length} updates available`,
			`${lines.join('\n')}\n\nNothing is downloaded yet.`,
			[
				{ key: 'install', text: primary.text, variant: 'primary', onPress: primary.onPress },
				{ key: 'close', text: 'Close', variant: 'secondary' },
			],
		)
	})
}

/**
 * What Update what is waiting does: find what is waiting if it is not known yet, install all of
 * it, then say what was installed and at which versions. It never shows the list dialog.
 */
export async function updateAll(): Promise<void> {
	if (state.checking) {
		toast('Still checking, one moment')
		return
	}
	if (!state.items.length) {
		await check(false)
	}
	const items = state.items
	if (!items.length) {
		toast('Nothing is waiting')
		return
	}
	const map = await names()
	await runUpdates(items, map)
}

async function runUpdates(items: api.Update[], map: Map<string, string>): Promise<void> {
	const done: api.Update[] = []
	for (const update of items) {
		try {
			const plan = await api.planInstall(update.id, update.channel)
			await api.install(plan)
			done.push(update)
			log(`update: ${update.id} ${update.installed ?? ''} -> ${update.available ?? ''}`)
		} catch (error) {
			noteError(`update ${update.id}`, error)
		}
	}

	if (!done.length) {
		toast('Nothing could be updated')
		return
	}

	// The files are on disk; only a reload makes them run.
	set({ items: state.items.filter(item => !done.some(other => other.id === item.id)) })
	log('update: on disk')
	void started(done, map)
	// Read the state again straight away, so what is left to update is what is really left.
	void check(false)
}

/**
 * The updates are on disk. Start them now if the app lets us, so nothing has to be reloaded;
 * if any of them cannot be started, say what was installed and fall back to the reload.
 */
async function started(done: api.Update[], map: Map<string, string>): Promise<void> {
	let outcome: Awaited<ReturnType<typeof makeLive>>
	if (!settings().lateStart) {
		log('updates: starting in place is off, so the app is reloaded')
		afterUpdate(done, map)
		return
	}
	try {
		// The app registers a plugin on its own install event, which lands just after the install
		// call returns. Without this the late start can look for a plugin that is not there yet.
		await new Promise(resolve => setTimeout(resolve, 300))
		outcome = await makeLive(done.map(update => update.id))
	} catch (error) {
		noteError('late start after an update', error)
		afterUpdate(done, map)
		return
	}

	if (!outcome.failed.length) {
		toast(done.length === 1 ? 'Installed, running now' : `Installed ${done.length}, running now`)
		log(`updates: ${done.length} started with no reload`)
		return
	}

	afterUpdate(done, map)
}

function afterUpdate(done: api.Update[], map: Map<string, string>): void {
	const current = settings()
	const lines = done.map(
		(update, index) => `${index + 1}. ${map.get(update.id) ?? update.id}   ${versions(update)}`,
	)
	const note = 'The new versions are on disk and start after a reload.'

	if (current.reloadAfterUpdate && !current.askBeforeReload) {
		log(`reload: ${done.length} update(s) on disk, reloading the app so they start`)
		toast(`Installed ${done.length}, restarting`)
		api.reload()
		return
	}

	if (dialogAvailable()) {
		openDialog({
			title: 'Installed',
			lines,
			note,
			primary: { text: 'Reload now', onPress: () => api.reload() },
			secondary: { text: 'Later' },
		})
		return
	}

	modal('Installed', `${lines.join('\n')}\n\n${note}`, [
		{ key: 'reload', text: 'Reload now', variant: 'primary', onPress: () => api.reload() },
		{ key: 'later', text: 'Later', variant: 'secondary' },
	])
}

/** Removes an installed plugin in place, no reload needed. */
export function openRemove(): void {
	void api
		.installed()
		.then(list => {
			if (!list.length) {
				toast('No plugins to remove')
				return
			}
			const buttons = list.slice(0, 8).map(plugin => ({
				key: plugin.id,
				text: `${plugin.name} ${plugin.version}`.trim(),
				variant: 'secondary',
				onPress: () => confirmRemove(plugin),
			}))
			buttons.push({ key: 'cancel', text: 'Cancel', variant: 'tertiary' } as any)
			modal('Remove a plugin', 'Pick the plugin to uninstall. Its settings go with it.', buttons as any)
		})
		.catch(error => noteError('list plugins', error))
}

function confirmRemove(plugin: api.Installed): void {
	modal(
		'Remove plugin?',
		`${plugin.name} and all of its settings will be removed. This cannot be undone.`,
		[
			{
				key: 'remove',
				text: 'Remove',
				variant: 'destructive',
				onPress: () => {
					void (async () => {
						try {
							await api.setEnabled(plugin.id, false).catch(() => {})
							await api.uninstall(plugin.id)
							log(`removed: ${plugin.id}`)
							toast(`${plugin.name} removed`)
							set({ items: state.items.filter(item => item.id !== plugin.id) })
						} catch (error) {
							noteError(`remove ${plugin.id}`, error)
							toast(`Could not remove ${plugin.name}`)
						}
					})()
				},
			},
			{ key: 'cancel', text: 'Cancel', variant: 'tertiary' },
		],
	)
}
