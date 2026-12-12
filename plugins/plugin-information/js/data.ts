/**
 * What is installed, and when each installed version was published.
 *
 * Valenced keeps no install or update time: the plugin list carries no date and
 * the store index has none either. The one honest source is the commit that put
 * that exact ZIP in the store's GitHub repository, so that is what this reads.
 * A version's release time never changes, so it is fetched once and kept.
 */

import { callNativeMethod } from '@valenced/modules/native'
import { VERSION, OWN_RELEASE_STAMP } from './settings'
import history from './release-history.json'
import initialHistory from './first-releases.json'
import moreHistory from './more-release-history.json'
import moreFirst from './more-first-releases.json'
import aliases from './store-aliases.json'
import deploymentEvidence from '../scripts/deployment-evidence.json'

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

export type DateCatalog = {
	schema: number
	aliases: Record<string, string>
	stores: Record<string, CatalogStore>
}
export type CatalogStore = {
	versions: Record<string, string>
	first: Record<string, string>
	versionsFromDeployments?: Record<string, string>
	firstFromDeployments?: Record<string, string>
}

export const CatalogUrl = 'https://raw.githubusercontent.com/Z3EM99/valenced-plugins/gh-pages/plugin-dates.json'
let catalog: DateCatalog | undefined
let catalogRequest: Promise<DateCatalog> | undefined
let lastRefresh = 0

export function loadDateCatalog(options: { fresh?: boolean } = {}): Promise<DateCatalog> {
	if (!options.fresh && catalog && Date.now() - lastRefresh < 60 * 60 * 1000) return Promise.resolve(catalog)
	if (catalogRequest) return catalogRequest
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), 6000)
	// A reload asks for the file as it is now: the query string defeats any
	// HTTP cache sitting between the device and the store.
	const url = options.fresh ? `${CatalogUrl}?t=${Date.now()}` : CatalogUrl
	catalogRequest = fetch(url, { signal: controller.signal })
		.then(async response => {
			if (!response.ok) throw new Error(`Date catalog HTTP ${response.status}`)
			const candidate = await response.json() as DateCatalog
			if (candidate?.schema !== 1 || !candidate?.stores || !candidate?.aliases) throw new Error('Unrecognized date catalog')
			catalog = candidate
			lastRefresh = Date.now()
			return candidate
		})
		.catch(error => {
			if (catalog) return catalog
			throw error
		})
		.finally(() => {
			clearTimeout(timer)
			catalogRequest = undefined
		})
	return catalogRequest
}

/** Which store entry a plugin belongs to, in the shared catalog. */
export function catalogStoreKey(entry: Entry, catalog?: DateCatalog): string | undefined {
	const repo = entry.repo?.replace(/\/+$/, '').replace(/\/index\.json$/, '').toLowerCase()
	return (repo ? catalog?.aliases[repo] : undefined) ?? storeKey(entry.repo)
}

export function catalogStore(entry: Entry, catalog?: DateCatalog): CatalogStore | undefined {
	const key = catalogStoreKey(entry, catalog)
	return key && Object.hasOwn(catalog?.stores ?? {}, key) ? catalog?.stores[key] : undefined
}

/** Newer than, equal to or older than, ignoring a pre-release suffix. */
export function compareVersions(left: string, right: string): number {
	const parts = (value: string) => (value.split('-')[0] ?? '').split('.').map(part => Number(part) || 0)
	const a = parts(left)
	const b = parts(right)
	for (let index = 0; index < Math.max(a.length, b.length); index++) {
		const gap = (a[index] ?? 0) - (b[index] ?? 0)
		if (gap !== 0) return gap > 0 ? 1 : -1
	}
	return (right.includes('-') ? 1 : 0) - (left.includes('-') ? 1 : 0)
}

/** The newest version the store's own history holds for this plugin. */
export function latestVersion(entry: Entry, catalog?: DateCatalog): string | undefined {
	const store = catalogStore(entry, catalog)
	if (!store) return undefined
	const prefix = `${entry.id}@`
	let best: string | undefined
	for (const key of Object.keys(store.versions)) {
		if (!key.startsWith(prefix)) continue
		const version = key.slice(prefix.length)
		if (!best || compareVersions(version, best) > 0) best = version
	}
	return best
}

export function catalogDate(entry: Entry, mode: 'updates' | 'releases', catalog?: DateCatalog): { stamp?: string; deployed?: boolean } {
	const key = catalogStoreKey(entry, catalog)
	const store = key && Object.hasOwn(catalog?.stores ?? {}, key) ? catalog?.stores[key] : undefined
	const version = `${entry.id}@${entry.version}`
	const date = mode === 'releases' ? store?.first[entry.id] : store?.versions[version]
	if (typeof date === 'string' && Number.isFinite(Date.parse(date))) return { stamp: date }
	if (mode === 'updates' && entry.id === 'com.z3em99.plugin-information' && entry.version === VERSION) return { stamp: OWN_RELEASE_STAMP }
	const evidence = key ? (deploymentEvidence as Record<string, Record<'first' | 'versions', Record<string, { date: string }>>>)[key] : undefined
	const alternative = mode === 'releases'
		? store?.firstFromDeployments?.[entry.id] ?? evidence?.first[entry.id]?.date
		: store?.versionsFromDeployments?.[version] ?? evidence?.versions[version]?.date
	if (typeof alternative === 'string' && Number.isFinite(Date.parse(alternative))) return { stamp: alternative, deployed: true }
	return { stamp: mode === 'releases' ? firstReleaseOf(entry) : bundledDates([entry])[version] }
}

/** Published artifact links come from the same on-device cache Valenced reads. */
const repoArtifacts = new Map<string, Promise<Map<string, string>>>()

async function artifactsOf(repo: string): Promise<Map<string, string>> {
	let pending = repoArtifacts.get(repo)
	if (!pending) {
		pending = call('valenced.plugins.repos.listPlugins', [repo])
			.then(raw => {
				const list = unwrap(raw)
				if (!Array.isArray(list)) throw new Error('repository index unavailable')
				const found = new Map<string, string>()
				for (const row of list) {
					if (!row || typeof row.id !== 'string') continue
					for (const [version, value] of Object.entries(row.versions ?? {})) {
						const url = (value as { url?: string } | null)?.url
						if (typeof url === 'string') found.set(`${row.id}@${version}`, url)
					}
				}
				return found
			})
			.catch(() => new Map<string, string>())
		repoArtifacts.set(repo, pending)
	}
	return pending
}

/** Where the store says one exact version lives, when it is on GitHub. */
export async function artifactTarget(entry: Entry, version: string): Promise<GitHubTarget | null> {
	if (!entry.repo) return null
	const artifacts = await artifactsOf(entry.repo)
	const url = artifacts.get(`${entry.id}@${version}`)
	const target = url ? githubTarget(url) : null
	if (!target) return null
	const safe = [target.owner, target.repo, target.branch].every(x => /^[\w.-]+$/.test(x) && x !== '.' && x !== '..')
	if (!safe) return null
	const path = target.path.split('/').map(decodeURIComponent)
	if (!path.every(x => x && x !== '.' && x !== '..' && !/[/\\]/.test(x))) return null
	if (path.at(-1) !== `${entry.id}@${version}.zip`) return null
	return target
}

/** The public commit feed for one exact archive. */
export const commitFeed = (target: GitHubTarget) =>
	`https://github.com/${target.owner}/${target.repo}/commits/${target.branch}/${target.path.split('/').map(encodeURIComponent).join('/')}.atom`

/** Resolve only exact, missing archives. No installed list goes to a server. */
export async function resolveMissingVersions(entries: Entry[], active: () => boolean, found: (key: string, date: string) => void): Promise<string[]> {
	let budget = 4
	const diagnostics: string[] = []
	for (const entry of entries) {
		if (!active() || budget === 0) break
		const version = `${entry.id}@${entry.version}`
		try {
			const key = dateCacheKey(entry)
			if (recentAttempts.has(key) && Date.now() - recentAttempts.get(key)! < 600_000) continue
			const target = await artifactTarget(entry, entry.version)
			if (!target || !active()) continue
			recentAttempts.set(key, Date.now())
			budget--
			const controller = new AbortController()
			const timeout = setTimeout(() => controller.abort(), 5000)
			try {
				const response = await fetch(commitFeed(target), { signal: controller.signal })
				if (response.status === 403 || response.status === 429) break
				if (!response.ok) throw new Error(`commit feed HTTP ${response.status}`)
				const xml = await response.text()
				const first = /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/.exec(xml)?.[1]
				const stamp = first && /<updated>([^<]+)<\/updated>/.exec(first)?.[1]
				if (stamp && /^\d{4}-\d\d-\d\dT/.test(stamp) && Number.isFinite(Date.parse(stamp))) found(key, new Date(stamp).toISOString())
			} finally { clearTimeout(timeout) }
		} catch (error) { diagnostics.push(`${version}: ${String(error)}`) }
	}
	return diagnostics
}

const recentAttempts = new Map<string, number>()
export const dateCacheKey = (entry: Entry) => JSON.stringify([entry.repo, entry.id, entry.version])
