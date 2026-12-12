/**
 * What is installed, and when each installed version was published.
 *
 * Valenced keeps no install or update time: the plugin list carries no date and
 * the store index has none either. The one honest source is the commit that put
 * that exact ZIP in the store's GitHub repository, so that is what this reads.
 * A version's release time never changes, so it is fetched once and kept.
 */

import { callNativeMethod } from '@valenced/modules/native'
import history from './release-history.json'
import initialHistory from './first-releases.json'
import moreHistory from './more-release-history.json'
import moreFirst from './more-first-releases.json'
import aliases from './store-aliases.json'

const call = callNativeMethod as unknown as (
	name: string,
	args: unknown[],
) => Promise<unknown>

export type Kind = 'theme' | 'plugin'

export interface Entry {
	id: string
	name: string
	author: string
	icon?: string
	version: string
	kind: Kind
	repo: string | null
}

interface RawVersion {
	nums?: number[]
	label?: string | null
}

interface RawManifest {
	id: string
	name: string
	author?: string
	icon?: string | null
	dependencies?: Record<string, { version?: string; optional?: boolean }>
	version?: RawVersion
}

interface RawPlugin {
	manifest?: RawManifest
	internal?: boolean
	api?: boolean
	source?: { repo?: string | null } | null
}

const ThemesApi = 'valenced.api.themes'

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
			const error = record.error as { message?: string } | undefined
			throw new Error(error?.message ?? 'the plugin list could not be read')
		}
		if ('result' in record) return record.result
	}
	return parsed
}

function versionOf(version: RawVersion | undefined): string {
	const nums = version?.nums ?? []
	return `${nums.join('.')}${version?.label ? `-${version.label}` : ''}`
}

/**
 * Valenced's own rule for a theme, from the plugin that runs its Themes screen:
 * a required dependency on the Themes API. Optional theme support stays a plugin.
 */
export function kindOf(manifest: RawManifest): Kind {
	if (manifest.id === ThemesApi) return 'theme'
	const dependency = manifest.dependencies?.[ThemesApi]
	return dependency && dependency.optional !== true ? 'theme' : 'plugin'
}

/** Every installed plugin that he installed himself, newest version known. */
export async function loadInstalled(): Promise<Entry[]> {
	const raw = unwrap(await call('valenced.plugins.list', []))
	if (!Array.isArray(raw)) throw new Error('the plugin list came back empty')

	const entries: Entry[] = []
	for (const item of raw as RawPlugin[]) {
		const manifest = item?.manifest
		if (!manifest?.id) continue
		// Valenced's own built-ins were never downloaded and have no release date.
		if (item.internal || item.api) continue
		entries.push({
			id: manifest.id,
			name: manifest.name,
			author: manifest.author ?? '',
			icon: manifest.icon ?? undefined,
			version: versionOf(manifest.version),
			kind: kindOf(manifest),
			repo: item.source?.repo ?? null,
		})
	}

	return entries
}

interface GitHubTarget {
	owner: string
	repo: string
	path: string
	branch: string
}

/** Stores served from a custom domain, which the URL alone does not identify. */
const KnownHosts: Record<string, { owner: string; repo: string; branch: string }> = {
	'community.valenced.app': {
		owner: 'Valenced',
		repo: 'valenced-community-plugins',
		branch: 'gh-pages',
	},
}

/** The GitHub file that holds an artifact, when its host lets us tell. */
export function githubTarget(artifactUrl: string): GitHubTarget | null {
	const match = /^https?:\/\/([^/]+)\/(.+)$/.exec(artifactUrl)
	if (!match) return null

	const host = match[1].toLowerCase()
	const rest = match[2]

	if (host.endsWith('.github.io')) {
		const parts = rest.split('/')
		const repo = parts[0]
		const path = parts.slice(1).join('/')
		if (!repo || !path) return null
		return {
			owner: host.slice(0, -'.github.io'.length),
			repo,
			path,
			branch: 'gh-pages',
		}
	}

	if (host === 'raw.githubusercontent.com') {
		const parts = rest.split('/')
		const path = parts.slice(3).join('/')
		if (!parts[0] || !parts[1] || !parts[2] || !path) return null
		return {
			owner: parts[0],
			repo: parts[1].replace(/\.git$/, ''),
			path,
			branch: parts[2],
		}
	}

	if (host === 'github.com') {
		// github.com/<owner>/<repo>/(blob|raw)/<branch>/<path>
		const parts = rest.split('/')
		const path = parts.slice(4).join('/')
		if (!parts[0] || !parts[1] || !['raw', 'blob'].includes(parts[2]) || !parts[3] || !path) return null
		return {
			owner: parts[0],
			repo: parts[1].replace(/\.git$/, ''),
			path,
			branch: parts[3],
		}
	}

	const known = KnownHosts[host]
	return known ? { ...known, path: rest } : null
}

const publishers: Record<string, keyof typeof history> = {
	'z3em99/valenced-plugins': 'Z3EM99',
	'dxckie-cell/valenced-plugins': 'dxckie-cell',
	'marklong0467/eskimoplugins': 'MarkLong0467',
	'valenced/valenced-community-plugins': 'Valenced',
}

function storeKey(repo: string | null): string | undefined {
	if (!repo) return undefined
	const base = repo.replace(/\/+$/, '').replace(/\/index\.json$/, '')
	const alias = (aliases as Record<string, string[]>)[base.toLowerCase()]
	if (alias) return alias[0]
	const target = githubTarget(`${base}/pool/probe.zip`)
	return target ? `${target.owner}/${target.repo}`.toLowerCase() : undefined
}

export function bundledDates(entries: Entry[]): Record<string, string> {
	const dates: Record<string, string> = {}
	for (const entry of entries) {
		const store = storeKey(entry.repo)
		if (!store) continue
		const publisher = publishers[store]
		const key = `${entry.id}@${entry.version}`
		const stamp = publisher ? (history[publisher] as Record<string, string>)[key]
			: (moreHistory as Record<string, Record<string, string>>)[store]?.[key]
		if (stamp) dates[key] = stamp
	}
	return dates
}

export function firstReleaseOf(entry: Entry): string | undefined {
	const store = storeKey(entry.repo)
	if (!store) return undefined
	const publisher = publishers[store]
	return publisher ? (initialHistory[publisher] as Record<string, string>)[entry.id]
		: (moreFirst as Record<string, Record<string, string>>)[store]?.[entry.id]
}

export function isCommunityImport(entry: Entry, date: string | undefined): boolean {
	return storeKey(entry.repo) === 'valenced/valenced-community-plugins' && date === '2026-10-24T13:41:30Z'
}

async function readText(url: string): Promise<string> {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), 6000)
	try {
		const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/atom+xml' } })
		if (!response.ok) throw new Error(`Commit feed HTTP ${response.status}`)
		return await response.text()
	} finally {
		clearTimeout(timer)
	}
}

/** Published artifact links come from the same on-device cache the Valenced UI reads. */
async function loadArtifacts(repo: string): Promise<Map<string, string>> {
	const raw = unwrap(await call('valenced.plugins.repos.listPlugins', [repo]))
	if (!Array.isArray(raw)) throw new Error('invalid repository response')
	const result = new Map<string, string>()
	for (const listing of raw) {
		if (!listing || typeof listing.id !== 'string') continue
		for (const [v, metadata] of Object.entries(listing.versions ?? {})) {
			const url = (metadata as { url?: string } | null)?.url
			if (typeof url === 'string') result.set(`${listing.id}@${v}`, url)
		}
	}
	return result
}

async function releaseDate(target: GitHubTarget): Promise<string | undefined> {
	const segments = [target.owner, target.repo, target.branch]
	if (!segments.every(segment => /^[\w.-]+$/.test(segment) && segment !== '.' && segment !== '..')) return
	const path = target.path.split('/').map(part => {
		const decoded = decodeURIComponent(part)
		if (!decoded || decoded === '.' || decoded === '..' || /[/\\]/.test(decoded)) throw new Error('invalid artifact path')
		return encodeURIComponent(decoded)
	}).join('/')
	const xml = await readText(`https://github.com/${target.owner}/${target.repo}/commits/${target.branch}/${path}.atom`)
	const first = /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/.exec(xml)?.[1]
	const date = first && /<updated>([^<]+)<\/updated>/.exec(first)?.[1]
	return date && Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : undefined
}

export interface Resolved {
	dates: Record<string, string>
	unknown: string[]
	diagnostics: string[]
}

const NextAttempt = new Map<string, number>()
let feedPausedUntil = 0

export async function resolveDates(
	entries: Entry[],
	known: { dates?: Record<string, string> },
	onDate: (key: string, date: string) => void,
	active: () => boolean,
): Promise<Resolved> {
	const dates = { ...known.dates, ...bundledDates(entries) }
	const unknown: string[] = []
	const diagnostics: string[] = []
	const repoCache = new Map<string, Promise<Map<string, string>>>()
	let budget = 10
	for (const entry of entries) {
		if (!active()) break
		const key = `${entry.id}@${entry.version}`
		if (dates[key]) continue
		try {
			if (!entry.repo) throw new Error('no source repository')
			if (budget < 1) throw new Error('queued for next visit')
			if (feedPausedUntil > Date.now()) throw new Error('commit feed asked to retry later')
			const attemptKey = `${entry.repo}:${key}`
			if ((NextAttempt.get(attemptKey) ?? 0) > Date.now()) throw new Error('retry cooling down')
			let artifacts = repoCache.get(entry.repo)
			if (!artifacts) {
				artifacts = loadArtifacts(entry.repo)
				repoCache.set(entry.repo, artifacts)
			}
			const artifact = (await artifacts).get(key)
			const target = artifact ? githubTarget(artifact) : null
			if (!active()) break
			if (!target) throw new Error(artifact ? 'unsupported release source' : 'installed version not in the cached index')
			NextAttempt.set(attemptKey, Date.now() + 60 * 60 * 1000)
			budget--
			const date = await releaseDate(target)
			if (!date) throw new Error('no matching public commit')
			if (!active()) break
			dates[key] = date
			onDate(key, date)
		} catch (error) {
			const reason = error instanceof Error ? error.message : 'lookup failed'
			if (reason === 'Commit feed HTTP 429') feedPausedUntil = Date.now() + 10 * 60 * 1000
			unknown.push(key)
			if (diagnostics.length < 30) diagnostics.push(`${key}: ${reason.slice(0, 120)}`)
		}
	}
	return { dates, unknown, diagnostics }
}
