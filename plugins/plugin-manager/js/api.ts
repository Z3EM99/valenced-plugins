/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The whole plugin talks to Valenced through its own native calls, the same
 * ones the app's plugin screen and Plugin Browser use, so nothing here is a
 * private door: install, uninstall, enable and the update check are the
 * platform's own, which is why they land without a reload.
 */
import { callNativeMethod, callNativeMethodSync } from '@valenced/modules/native'
import { reloadApp } from '@valenced/modules/native/app'

export interface Repo {
	url: string
	enabled: boolean
	internal?: boolean
}

export interface Update {
	id: string
	repo?: string
	installed?: string
	available?: string
	channel?: string
	blocker?: unknown
}

export interface Installed {
	id: string
	name: string
	version: string
	repo: string | null
	internal?: boolean
}

// newer Valenced wraps replies as { result } or { error }, older builds return the value itself
let wrapped = false
let probed = false

export async function native<T = unknown>(
	name: string,
	args: unknown[] = [],
): Promise<T> {
	const reply = await (callNativeMethod as any)(name, args)
	probed = true

	const keys =
		reply && typeof reply === 'object' && !Array.isArray(reply)
			? Object.keys(reply)
			: []
	if (keys.length === 1 && keys[0] === 'result') {
		wrapped = true
		return reply.result as T
	}
	if (keys.length === 1 && keys[0] === 'error') {
		wrapped = true
		const { message, code } = reply.error ?? {}
		throw Object.assign(new Error(message ?? code ?? 'Unknown error'), {
			code,
		})
	}
	return reply as T
}

/** The reply shape is only known after the first call, so make one if nothing has been sent yet. */
export async function usesEnvelope(): Promise<boolean> {
	if (!probed) await native('valenced.plugins.repos.list').catch(() => {})
	return wrapped
}

export const repos = () => native<Repo[]>('valenced.plugins.repos.list')

export const refreshRepo = (url: string) =>
	native('valenced.plugins.repos.refresh', [url])

export async function listUpdates(): Promise<Update[]> {
	const envelope = await usesEnvelope()
	if (envelope) return (await native<Update[]>('valenced.plugins.listUpdates')) ?? []
	const added = await repos().catch(() => [] as Repo[])
	return listUpdatesFor(added)
}

/**
 * The updates from a repository list already in hand, one request per repository, all of them
 * at once. Asking them one after another is what made the check slow: every repository paid
 * its own round trip in turn.
 */
export async function listUpdatesFor(added: Repo[]): Promise<Update[]> {
	const wanted = added.filter(item => item.enabled && !item.internal)
	const answers = await Promise.all(
		wanted.map(repo =>
			native<Update[]>('valenced.plugins.repos.listUpdates', [repo.url]).catch(
				() => [] as Update[],
			),
		),
	)
	const out: Update[] = []
	answers.forEach((found, index) => {
		for (const update of found ?? []) out.push({ ...update, repo: wanted[index].url })
	})
	return out
}

export async function installed(): Promise<Installed[]> {
	const list = await native<any[]>('valenced.plugins.list')
	return (list ?? [])
		.filter(plugin => !plugin?.internal)
		.map(plugin => ({
			id: plugin.manifest.id,
			name: plugin.manifest.name,
			version: String(plugin.manifest.version ?? ''),
			repo: plugin.source?.repo ?? null,
		}))
}

export async function planInstall(id: string, channel?: string) {
	const envelope = await usesEnvelope()
	return native<any>(
		'valenced.plugins.planInstall',
		envelope
			? [id, { skipMissingOptionals: true }]
			: [id, null, channel ?? null, null],
	)
}

export const install = (plan: unknown) => native('valenced.plugins.install', [plan])

export const setEnabled = (id: string, on: boolean) =>
	native('valenced.plugins.setEnabled', [id, on, on])

export const uninstall = (id: string) => native('valenced.plugins.uninstall', [id])

/** Opens the system file picker; Valenced confirms and installs the ZIP itself. */
export function installFromFile(): void {
	try {
		callNativeMethodSync('valenced.plugins.installFile', [])
	} catch {
		// An older build without the picker.
	}
}

/** Restarts the app, which is the only way new plugin code can start running. */
export function reload(): void {
	try {
		reloadApp()
	} catch {
		void native('valenced.app.reload').catch(() => {})
	}
}
