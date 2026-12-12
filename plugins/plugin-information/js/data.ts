/**
 * What is installed, and when each installed version was published.
 *
 * Valenced keeps no install or update time: the plugin list carries no date and
 * the store index has none either. The one honest source is the commit that put
 * that exact ZIP in the store's GitHub repository, so that is what this reads.
 * A version's release time never changes, so it is fetched once and kept.
 */

import { callNativeMethod } from '@valenced/modules/native'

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
		const path = parts.slice(5).join('/')
		if (!parts[0] || !parts[1] || !parts[4] || !path) return null
		return {
			owner: parts[0],
			repo: parts[1].replace(/\.git$/, ''),
			path,
			branch: parts[4],
		}
	}

	const known = KnownHosts[host]
	return known ? { ...known, path: rest } : null
}

async function readJson(url: string): Promise<unknown> {
	const response = await fetch(url, {
		headers: { Accept: 'application/vnd.github+json' },
	})
	if (!response.ok) return null
	return response.json()
}

/** The artifact URL of one published version, from the store index that lists it. */
async function artifactOf(
	repo: string,
	id: string,
	version: string,
): Promise<string | null> {
	const index = (await readJson(repo)) as {
		plugins?: Record<string, { versions?: Record<string, { url?: string }> }>
	} | null
	const url = index?.plugins?.[id]?.versions?.[version]?.url
	return typeof url === 'string' ? url : null
}

/** When the commit that published this exact file landed. */
async function releaseDate(target: GitHubTarget): Promise<string | null> {
	const query = `path=${encodeURIComponent(target.path)}&sha=${encodeURIComponent(target.branch)}&per_page=1`
	const body = await readJson(
		`https://api.github.com/repos/${target.owner}/${target.repo}/commits?${query}`,
	)
	if (!Array.isArray(body) || body.length === 0) return null
	const date = (body[0] as { commit?: { committer?: { date?: string } } })?.commit
		?.committer?.date
	return typeof date === 'string' ? date : null
}

export interface Resolved {
	dates: Record<string, string>
	artifacts: Record<string, string>
	/** `<id>@<version>` keys with no honest date to show. */
	unknown: string[]
}

/** Fills in the release time of every version that does not have one yet. */
export async function resolveDates(
	entries: Entry[],
	known: { dates?: Record<string, string>; artifacts?: Record<string, string> },
): Promise<Resolved> {
	const dates = { ...(known.dates ?? {}) }
	const artifacts = { ...(known.artifacts ?? {}) }
	const unknown: string[] = []

	for (const entry of entries) {
		const key = `${entry.id}@${entry.version}`
		if (dates[key]) continue

		try {
			let artifact: string | undefined = artifacts[key]
			if (!artifact && entry.repo) {
				artifact = (await artifactOf(entry.repo, entry.id, entry.version)) ?? undefined
				if (artifact) artifacts[key] = artifact
			}
			if (!artifact) {
				unknown.push(key)
				continue
			}

			const target = githubTarget(artifact)
			if (!target) {
				unknown.push(key)
				continue
			}

			const date = await releaseDate(target)
			if (date) dates[key] = date
			else unknown.push(key)
		} catch {
			unknown.push(key)
		}
	}

	return { dates, artifacts, unknown }
}
