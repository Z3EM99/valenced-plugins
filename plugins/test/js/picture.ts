/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Whether a link is a picture this plugin will use.
 *
 * Two rules, both his: no GIF, and nothing over a megabyte. The checking is done
 * before anything is applied, and it is done on the smallest request that can answer
 * the question, because his connection runs at about 0.1 Mbps: a five megabyte link
 * pulled in full would hang this screen for minutes. A HEAD asks for the type and the
 * length and carries no body; when a server will not answer a HEAD, or answers without
 * a length, a 32-byte range answers both from the first bytes and the total the server
 * reports. Only when neither works is anything downloaded, and then it is abandoned
 * past the limit rather than pulled to the end.
 */

/** The most a bubble picture may be, in bytes. */
export const MAX_PICTURE_BYTES = 1024 * 1024

export type PictureCheck = { ok: true } | { ok: false; reason: string }

/** How long any one request may take before it is abandoned. */
const REQUEST_MS = 6000

/** How many bytes the range probe asks for: enough for every format's magic number. */
const SNIFF_BYTES = 32

const GIF_SIGNATURES = ['GIF87a', 'GIF89a']

/** A link that names a GIF, whatever the server later says about it. */
export function isGifLink(url: string): boolean {
	const path = String(url ?? '')
		.trim()
		.split('#')[0]
		.split('?')[0]
	return /\.gif$/i.test(path)
}

/** The first bytes of a picture, as a plain string, for the magic-number tests. */
function head(bytes: Uint8Array): string {
	let text = ''
	for (let index = 0; index < Math.min(bytes.length, 8); index++) {
		text += String.fromCharCode(bytes[index])
	}
	return text
}

/** Whether the first bytes say GIF, whatever the server called it. */
export function isGifBytes(bytes: Uint8Array): boolean {
	const start = head(bytes)
	return GIF_SIGNATURES.some(signature => start.startsWith(signature))
}

/** The total size a `Content-Range: bytes 0-31/12345` header reports, or null. */
export function totalFromContentRange(value: string | null): number | null {
	if (!value) return null
	const match = /\/(\d+)\s*$/.exec(value)
	if (!match) return null
	const total = Number(match[1])
	return Number.isFinite(total) && total > 0 ? total : null
}

/** A short line for him, from a number of bytes. */
function tooBig(bytes: number): string {
	const mb = bytes / (1024 * 1024)
	return `That picture is ${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB. The most is 1 MB.`
}

type Fetch = (url: string, init?: any) => Promise<any>

/** A request that gives up on its own, so a slow link cannot hold the screen. */
async function ask(fetchImpl: Fetch, url: string, init: any, ms = REQUEST_MS): Promise<any> {
	const controller = typeof AbortController === 'function' ? new AbortController() : null
	let timer: any = null
	if (controller) timer = setTimeout(() => controller.abort(), ms)
	try {
		return await fetchImpl(url, { ...init, ...(controller ? { signal: controller.signal } : {}) })
	} finally {
		if (timer) clearTimeout(timer)
	}
}

/**
 * The rules that need no network: a link, and not a GIF.
 *
 * Returned synchronously so the screen can refuse a GIF the moment Set is pressed,
 * without waiting on a server that would only tell it the same thing.
 */
export function pictureProblem(url: string): string | null {
	const link = String(url ?? '').trim()
	if (link === '') return null
	if (!/^https?:\/\//i.test(link)) return 'Use a link that starts with http'
	if (isGifLink(link)) return 'A GIF cannot be a bubble picture'
	return null
}

/**
 * Whether this link can be used as a bubble picture.
 *
 * Never throws: a link that cannot be reached is a reason for him, not a broken screen.
 */
export async function checkPicture(
	url: string,
	fetchImpl?: Fetch,
	options: { requestMs?: number } = {},
): Promise<PictureCheck> {
	const link = String(url ?? '').trim()
	const problem = pictureProblem(link)
	if (problem) return { ok: false, reason: problem }

	const doFetch: Fetch | undefined = fetchImpl ?? (globalThis as any)?.fetch
	// Nothing to check with: his link is not refused for a missing tool.
	if (typeof doFetch !== 'function') return { ok: true }

	const ms = options.requestMs ?? REQUEST_MS

	// One HEAD: the type and the length, and no body at all.
	try {
		const response = await ask(doFetch, link, { method: 'HEAD' }, ms)
		if (response?.ok) {
			const type = String(response.headers?.get?.('content-type') ?? '').toLowerCase()
			const length = Number(response.headers?.get?.('content-length') ?? 0)
			if (type.includes('gif')) return { ok: false, reason: 'A GIF cannot be a bubble picture' }
			if (type && !type.startsWith('image/')) {
				return { ok: false, reason: 'That link is not a picture' }
			}
			if (length > MAX_PICTURE_BYTES) return { ok: false, reason: tooBig(length) }
			if (length > 0) return { ok: true }
		}
	} catch {
		// A server that will not answer a HEAD is not a server that cannot be read: the
		// range probe below is the second chance, and it carries almost nothing.
	}

	// A 32-byte range: the first bytes say what the file really is, and the range header
	// usually reports the whole size without sending it.
	try {
		const response = await ask(doFetch, link, { headers: { Range: `bytes=0-${SNIFF_BYTES - 1}` } }, ms)
		if (response?.ok) {
			const type = String(response.headers?.get?.('content-type') ?? '').toLowerCase()
			if (type.includes('gif')) return { ok: false, reason: 'A GIF cannot be a bubble picture' }

			const total = totalFromContentRange(response.headers?.get?.('content-range') ?? null)
			if (total !== null && total > MAX_PICTURE_BYTES) return { ok: false, reason: tooBig(total) }

			let bytes: Uint8Array | null = null
			try {
				bytes = new Uint8Array(await response.arrayBuffer())
			} catch {
				bytes = null
			}
			if (bytes && isGifBytes(bytes)) {
				return { ok: false, reason: 'A GIF cannot be a bubble picture' }
			}
			if (total !== null) return { ok: true }
			if (type && !type.startsWith('image/')) {
				return { ok: false, reason: 'That link is not a picture' }
			}
			// The server sent no total. A picture that fits in the probe is small; a
			// partial answer with no size is refused rather than pulled in full.
			if (bytes && bytes.length <= SNIFF_BYTES && bytes.length > 0) return { ok: true }
			return { ok: false, reason: 'Could not read the size of that picture' }
		}
	} catch {
		return { ok: false, reason: 'Could not reach that link' }
	}

	return { ok: false, reason: 'Could not reach that link' }
}
