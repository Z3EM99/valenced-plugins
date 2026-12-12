/**
 * Valenced's own plugin system, through the documented native bridge.
 *
 * Nothing here invents an update source: the list, the update check, the plan,
 * the install and the hold are the app's own, so a version this plugin installs
 * is exactly the version Valenced's own updater would have picked.
 */

import { callNativeMethod } from '@valenced/modules/native'
import { existsSync, readFileSync } from '@valenced/modules/native/fs'
import { pluginDistDirFor } from '@valenced/plugins/constants'

const call = callNativeMethod as unknown as (
	name: string,
	args: unknown[],
) => Promise<unknown>

export type Kind = 'plugin' | 'theme'

export interface Entry {
	id: string
	name: string
	author: string
	icon?: string
	version: string
	/** Version in the install folder that only runs after a reload. */
	pending?: string
	kind: Kind
	repo: string | null
	/** Updates paused, by him or by this plugin's blacklist. */
	held: boolean
}

export interface Update {
	id: string
	installed: string
	available: string
	channel: string
	repo: string
	size: number
	blocker: { type?: string } | null
	includes: { id: string; version: string }[]
}

export interface Repo {
	url: string
	enabled: boolean
	internal: boolean
	name: string | null
}

interface RawVersion {
	nums?: number[]
	label?: string | null
}

function unwrap(value: unknown): unknown {
	let parsed = value
	if (typeof parsed === 'string') {
		try {
			parsed = JSON.parse(parsed)
		} catch {
			return null
		}
	}
	if (parsed && typeof parsed === 'object') {
		const record = parsed as Record<string, unknown>
		if ('error' in record) {
			const error = record.error as { message?: string; code?: string } | undefined
			throw new Error(error?.message ?? error?.code ?? 'the plugin system refused the call')
		}
		if ('result' in record) return record.result
	}
	return parsed
}

async function callPlugin<T>(method: string, args: unknown[] = []): Promise<T> {
	return unwrap(await call(method, args)) as T
}

/** `{ nums, label }` or a plain string, as the manifests and the payload use both. */
export function versionOf(version: unknown): string {
	if (typeof version === 'string') return version
	if (version && typeof version === 'object') {
		const raw = version as RawVersion
		const nums = raw.nums ?? []
		if (!nums.length) return ''
		return `${nums.join('.')}${raw.label ? `-${raw.label}` : ''}`
	}
	return ''
}

/** The version sitting in the install folder, when it is not the one running. */
function pendingOf(id: string, live: string): string | undefined {
	try {
		const path = `${pluginDistDirFor(id)}/manifest.json`
		if (!path || path.startsWith('undefined') || !existsSync(path)) return undefined
		const text = readFileSync(path)
		const onDisk = versionOf((JSON.parse(text) as { version?: unknown }).version)
		return onDisk && onDisk !== live ? onDisk : undefined
	} catch {
		return undefined
	}
}

function isTheme(manifest: Record<string, unknown>): boolean {
	const dependencies = manifest.dependencies as
		| Record<string, { optional?: boolean }>
		| undefined
	const themes = dependencies?.['valenced.api.themes']
	return Boolean(themes && themes.optional !== true)
}

/** Every plugin and theme he installed himself, alphabetically. */
export async function listInstalled(): Promise<Entry[]> {
	const raw = await callPlugin<unknown>('valenced.plugins.list', [])
	if (!Array.isArray(raw)) throw new Error('the plugin list came back empty')

	const entries: Entry[] = []
	for (const item of raw as Record<string, any>[]) {
		const manifest = item?.manifest
		if (!manifest?.id) continue
		// Valenced's own built-ins were never downloaded and never update.
		if (item.internal || item.api) continue
		const version = versionOf(manifest.version)
		entries.push({
			id: manifest.id,
			name: manifest.name ?? manifest.id,
			author: typeof manifest.author === 'string' ? manifest.author : '',
			icon: manifest.icon ?? undefined,
			version,
			pending: pendingOf(manifest.id, version),
			kind: isTheme(manifest) ? 'theme' : 'plugin',
			repo: item.source?.repo ?? null,
			held: item.source?.held === true,
		})
	}

	entries.sort((a, b) => a.name.localeCompare(b.name))
	return entries
}

export async function listUpdates(): Promise<Update[]> {
	const raw = await callPlugin<unknown>('valenced.plugins.listUpdates', [])
	return Array.isArray(raw) ? (raw as Update[]) : []
}

export function planInstall(id: string): Promise<unknown> {
	return callPlugin('valenced.plugins.planInstall', [
		id,
		{ skipMissingOptionals: true },
	])
}

export function install(plan: unknown): Promise<{
	installed: string[]
	pending: string[]
	skipped: string[]
}> {
	return callPlugin('valenced.plugins.install', [plan])
}

export function setHeld(id: string, held: boolean): Promise<unknown> {
	return callPlugin('valenced.plugins.setHeld', [id, held])
}

export async function listRepos(): Promise<Repo[]> {
	const raw = await callPlugin<unknown>('valenced.plugins.repos.list', [])
	return Array.isArray(raw) ? (raw as Repo[]) : []
}

/** Refreshes every repository he added, and reports the ones that failed. */
export async function refreshRepos(): Promise<{ url: string; error: unknown }[]> {
	const repos = await listRepos()
	const errors: { url: string; error: unknown }[] = []
	await Promise.all(
		repos
			.filter(repo => !repo.internal && repo.enabled)
			.map(repo =>
				callPlugin('valenced.plugins.repos.refresh', [repo.url]).catch(error => {
					errors.push({ url: repo.url, error })
				}),
			),
	)
	return errors
}
