/**
 * What a release changed, from the best public source each store has.
 *
 * Three sources, in this order:
 *  - the shared notes catalog this repo publishes for its own plugins, built
 *    from the commit that shipped each version;
 *  - the store repository's GitHub releases, whose titles are the version tag;
 *  - the subject of the commit that added that exact ZIP to the store, which
 *    several third-party stores write by hand.
 * A store that publishes none of these gets an honest "no notes" answer,
 * never a made-up summary.
 */

import { type Entry, artifactTarget, commitFeed, githubTarget } from './data'

const NotesUrl = 'https://raw.githubusercontent.com/Z3EM99/valenced-plugins/gh-pages/plugin-notes.json'

let catalogNotes: Record<string, string> | undefined
let catalogRequest: Promise<Record<string, string>> | undefined
const repoNotes = new Map<string, Promise<Map<string, string>>>()
const commitNotes = new Map<string, Promise<string | null>>()

async function readText(url: string, ms: number): Promise<string> {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), ms)
	try {
		const response = await fetch(url, { signal: controller.signal })
		if (!response.ok) throw new Error(`HTTP ${response.status}`)
		return await response.text()
	} finally {
		clearTimeout(timer)
	}
}

async function loadNotesCatalog(): Promise<Record<string, string>> {
	if (catalogNotes) return catalogNotes
	if (catalogRequest) return catalogRequest
	catalogRequest = readText(NotesUrl, 6000)
		.then(text => {
			const parsed = JSON.parse(text) as { schema?: number; notes?: Record<string, string> }
			if (parsed?.schema !== 1 || !parsed?.notes) throw new Error('Unrecognized notes catalog')
			catalogNotes = parsed.notes
			return catalogNotes
		})
		.catch(() => catalogNotes ?? {})
		.finally(() => {
			catalogRequest = undefined
		})
	return catalogRequest
}

function decode(text: string): string {
	return text
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, '&')
}

function plain(xml: string): string {
	return decode(decode(xml))
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/(p|li|h\d|div)>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.split('\n')
		.map(line => line.trim())
		.filter(Boolean)
		.join('\n')
		.trim()
}

/** Release workflows say nothing about the change; neither do pool rebuilds. */
const boilerplate = [
	/^automated release of\b/i,
	/^publish(ed)? \d+ plugin release\(s\)\.?$/i,
	/^publish plugin release\(s\)\.?$/i,
	/^refresh (the )?(public )?plugin date/i,
	/^update index\.?$/i,
]

const isBoilerplate = (text: string) => boilerplate.some(pattern => pattern.test(text))

/** The notes a store's GitHub repository published, keyed by release title. */
async function githubNotes(entry: Entry): Promise<Map<string, string> | undefined> {
	const base = entry.repo?.replace(/\/+$/, '').replace(/\/index\.json$/, '')
	const target = base ? githubTarget(`${base}/pool/probe.zip`) : null
	if (!target) return undefined
	const key = `${target.owner}/${target.repo}`.toLowerCase()
	let pending = repoNotes.get(key)
	if (!pending) {
		pending = readText(`https://github.com/${target.owner}/${target.repo}/releases.atom`, 6000)
			.then(xml => {
				const found = new Map<string, string>()
				for (const match of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
					const body = match[1] ?? ''
					const title = plain(/<title[^>]*>([\s\S]*?)<\/title>/.exec(body)?.[1] ?? '')
					const content = plain(/<content[^>]*>([\s\S]*?)<\/content>/.exec(body)?.[1] ?? '')
					if (!title || !content || isBoilerplate(content)) continue
					found.set(title, content)
				}
				return found
			})
			.catch(() => new Map<string, string>())
		repoNotes.set(key, pending)
	}
	return pending
}

/** What the store's own commit said about shipping this exact ZIP. */
async function commitSubject(entry: Entry, version: string): Promise<string | null> {
	const target = await artifactTarget(entry, version)
	if (!target) return null
	const url = commitFeed(target)
	let pending = commitNotes.get(url)
	if (!pending) {
		pending = readText(url, 6000)
			.then(xml => {
				const first = /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/.exec(xml)?.[1] ?? ''
				const title = plain(/<title[^>]*>([\s\S]*?)<\/title>/.exec(first)?.[1] ?? '')
				if (!title || isBoilerplate(title) || /^recent commits to /i.test(title)) return null
				return title
			})
			.catch(() => null)
		commitNotes.set(url, pending)
	}
	return pending
}

/** The notes for one exact version, or null when the store published none. */
export async function releaseNotes(entry: Entry, version: string): Promise<string | null> {
	const catalog = await loadNotesCatalog()
	const shared = catalog[`${entry.id}@${version}`]
	if (shared) return shared
	const notes = await githubNotes(entry)
	if (notes) {
		const short = entry.id.split('.').pop() ?? entry.id
		for (const key of [`${entry.id}@${version}`, `${short}@${version}`, version]) {
			const text = notes.get(key)
			if (text) return text
		}
	}
	return commitSubject(entry, version)
}
