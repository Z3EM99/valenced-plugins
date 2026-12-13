/**
 * Writes a look onto his own account.
 *
 * Nothing here runs until he presses Apply. Each part is its own request, so a
 * part Discord refuses (a Nitro-only decoration, a server he is not in) is
 * reported on its own and never takes the rest of the copy down with it.
 *
 * The field names follow what Discord's own mobile client sends when its Save
 * button runs: avatar and the account cosmetics on the account, banner, accent
 * colour, theme colours and the collectibles list on the profile.
 */

import {
	EFFECT_TYPE,
	FRAME_TYPE,
	type Look,
	accountRequest,
	currentUser,
	isMember,
	ownCollectibles,
	avatarUrl,
	bannerUrl,
} from './look'

type Any = Record<string, any>

export interface Choices {
	avatar: boolean
	banner: boolean
	colour: boolean
	decoration: boolean
	effect: boolean
	nameplate: boolean
	tag: boolean
	frame: boolean
}

export interface Step {
	label: string
	ok: boolean
	note?: string
}

export const rowLabels = {
	avatar: 'Avatar',
	banner: 'Banner',
	colour: 'Accent colour',
	decoration: 'Avatar decoration',
	effect: 'Profile effect',
	nameplate: 'Nameplate',
	tag: 'Server tag',
	frame: 'Profile frame',
} as const

const MIME: Record<string, string> = {
	png: 'image/png',
	gif: 'image/gif',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	webp: 'image/webp',
}

const BASE64 =
	'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function toBase64(bytes: Uint8Array): string {
	let out = ''
	let index = 0
	for (; index + 2 < bytes.length; index += 3) {
		const chunk =
			(bytes[index] << 16) | (bytes[index + 1] << 8) | bytes[index + 2]
		out +=
			BASE64[(chunk >> 18) & 63] +
			BASE64[(chunk >> 12) & 63] +
			BASE64[(chunk >> 6) & 63] +
			BASE64[chunk & 63]
	}
	const rest = bytes.length - index
	if (rest === 1) {
		const chunk = bytes[index] << 16
		out += `${BASE64[(chunk >> 18) & 63]}${BASE64[(chunk >> 12) & 63]}==`
	} else if (rest === 2) {
		const chunk = (bytes[index] << 16) | (bytes[index + 1] << 8)
		out += `${BASE64[(chunk >> 18) & 63]}${BASE64[(chunk >> 12) & 63]}${BASE64[(chunk >> 6) & 63]}=`
	}
	return out
}

/** The image behind a CDN url, as the data uri Discord accepts for an upload. */
async function imageDataUri(url: string): Promise<string> {
	try {
		return await imageViaXhr(url)
	} catch (first) {
		return imageViaFetch(url).catch(() => {
			throw first
		})
	}
}

function imageViaFetch(url: string): Promise<string> {
	return fetch(url)
		.then(response => response.blob())
		.then(
			blob =>
				new Promise<string>((resolve, reject) => {
					const reader = new FileReader()
					reader.onload = () => resolve(String(reader.result))
					reader.onerror = () => reject(new Error('the image could not be read'))
					reader.readAsDataURL(blob)
				}),
		)
}

function imageViaXhr(url: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const request = new XMLHttpRequest()
		request.open('GET', url)
		request.responseType = 'arraybuffer'
		request.onload = () => {
			if (request.status < 200 || request.status >= 300) {
				reject(new Error(`the image could not be downloaded (${request.status})`))
				return
			}
			try {
				const bytes = new Uint8Array(request.response as ArrayBuffer)
				if (bytes.length === 0) {
					reject(new Error('the image came back empty'))
					return
				}
				const extension = (url.split('?')[0].split('.').pop() ?? 'png').toLowerCase()
				const mime = MIME[extension] ?? 'image/png'
				resolve(`data:${mime};base64,${toBase64(bytes)}`)
			} catch (error) {
				reject(error instanceof Error ? error : new Error(String(error)))
			}
		}
		request.onerror = () => reject(new Error('the image could not be downloaded'))
		request.send()
	})
}

function firstError(errors: unknown, prefix = ''): string {
	if (!errors || typeof errors !== 'object') return ''
	if (Array.isArray(errors)) {
		for (const item of errors) {
			const found = firstError(item, prefix)
			if (found) return found
		}
		return ''
	}
	const record = errors as Any
	if (typeof record.message === 'string' && record.message) {
		return prefix ? `${prefix}: ${record.message}` : record.message
	}
	for (const key of Object.keys(record)) {
		const found = firstError(record[key], prefix ? `${prefix}.${key}` : key)
		if (found) return found
	}
	return ''
}

/** What Discord said, in a line he can read. */
export function describeError(error: unknown): string {
	const failure = error as Any
	const body = failure?.body ?? failure?.response?.body ?? failure?.error?.body
	if (body && typeof body === 'object') {
		const message = typeof body.message === 'string' ? body.message : ''
		const detail = firstError(body.errors)
		if (message && detail) return `${message} (${detail})`
		if (message) return message
		if (detail) return detail
	}
	const message = failure?.message
	if (typeof message === 'string' && message) {
		// The networking layer's own wording tells him nothing useful.
		if (message.includes('Request has been terminated')) {
			return 'the request did not go through'
		}
		return message
	}
	return 'Discord refused the change'
}

function skuOf(item: { skuId?: string; sku_id?: string } | undefined): string | null {
	if (!item) return null
	const sku = item.skuId ?? item.sku_id
	return typeof sku === 'string' ? sku : null
}

export async function applyLook(look: Look, choices: Choices): Promise<Step[]> {
	const steps: Step[] = []
	const me = currentUser()
	const userId = me?.id
	if (typeof userId !== 'string') {
		return [{ label: 'Profile', ok: false, note: 'No signed-in account' }]
	}

	// Discord's own save, so the route and the method are its own. Everything
	// goes to that one account route, which is what accepts an avatar, a banner,
	// the colour and the collectibles together.
	const account = accountRequest()
	if (typeof account?.saveProfileAndAccountRequest !== 'function') {
		return [
			{
				label: 'Discord',
				ok: false,
				note: 'The account save is not loaded yet. Reopen the app and try again.',
			},
		]
	}

	const send = (body: Any) =>
		account.saveProfileAndAccountRequest?.(body, {}) as Promise<unknown>

	const copyImage = async (
		label: string,
		hash: string,
		url: (force: 'png' | 'gif') => string,
		field: string,
	) => {
		const animated = hash.startsWith('a_')
		try {
			const uri = await imageDataUri(url(animated ? 'gif' : 'png'))
			await send({ [field]: uri })
			steps.push({
				label,
				ok: true,
				note: animated ? 'copied as an animated image' : undefined,
			})
		} catch (error) {
			if (!animated) {
				steps.push({ label, ok: false, note: describeError(error) })
				return
			}
			try {
				const uri = await imageDataUri(url('png'))
				await send({ [field]: uri })
				steps.push({
					label,
					ok: true,
					note: 'copied as a still image; an animated one needs Nitro',
				})
			} catch (second) {
				steps.push({ label, ok: false, note: describeError(second) })
			}
		}
	}

	if (choices.avatar && look.avatarHash) {
		await copyImage(
			rowLabels.avatar,
			look.avatarHash,
			force => avatarUrl(look.userId, look.avatarHash, 512, force) ?? '',
			'avatar',
		)
	}

	if (choices.banner && look.bannerHash) {
		await copyImage(
			rowLabels.banner,
			look.bannerHash,
			force => bannerUrl(look.userId, look.bannerHash, 1024, force) ?? '',
			'banner',
		)
	}

	if (choices.colour) {
		const body: Any = {}
		if (typeof look.accentColor === 'number') body.accent_color = look.accentColor
		if (look.themeColors && look.themeColors.length > 0) {
			body.theme_colors = look.themeColors
		}
		if (Object.keys(body).length > 0) {
			try {
				await send(body)
				steps.push({ label: rowLabels.colour, ok: true })
			} catch (error) {
				steps.push({
					label: rowLabels.colour,
					ok: false,
					note: describeError(error),
				})
			}
		}
	}

	if (choices.decoration && look.decorationSkuId) {
		try {
			await send({ avatar_decoration_sku_id: look.decorationSkuId })
			steps.push({ label: rowLabels.decoration, ok: true })
		} catch (error) {
			steps.push({
				label: rowLabels.decoration,
				ok: false,
				note: describeError(error),
			})
		}
	}

	if (choices.nameplate && look.nameplateSkuId) {
		try {
			await send({ nameplate_sku_id: look.nameplateSkuId })
			steps.push({ label: rowLabels.nameplate, ok: true })
		} catch (error) {
			steps.push({
				label: rowLabels.nameplate,
				ok: false,
				note: describeError(error),
			})
		}
	}

	if (choices.tag && look.guild?.guildId) {
		if (!isMember(look.guild.guildId)) {
			steps.push({
				label: rowLabels.tag,
				ok: false,
				note: 'you are not in that server',
			})
		} else {
			try {
				await send({ primary_guild_id: look.guild.guildId })
				steps.push({ label: rowLabels.tag, ok: true })
			} catch (error) {
				steps.push({
					label: rowLabels.tag,
					ok: false,
					note: describeError(error),
				})
			}
		}
	}

	const wantsEffect = choices.effect && look.effectSkuId
	const wantsFrame = choices.frame && look.frameSkuId

	if (wantsEffect || wantsFrame) {
		const mine = ownCollectibles()
		const kept: string[] = []

		// If his own profile is not cached, the list would arrive without his
		// decoration and nameplate, and Discord would drop them. Seed them from
		// the account itself so a copied effect never costs him what he owns.
		if (mine.length === 0) {
			const self = currentUser()
			const decoration =
				self?.avatarDecoration?.skuId ?? self?.avatar_decoration_data?.sku_id
			const nameplate = self?.collectibles?.nameplate?.skuId
			if (typeof decoration === 'string') kept.push(decoration)
			if (typeof nameplate === 'string') kept.push(nameplate)
		}

		for (const item of mine) {
			const sku = skuOf(item)
			if (!sku) continue
			if (item.type === EFFECT_TYPE) {
				if (!wantsEffect) kept.push(sku)
				continue
			}
			if (item.type === FRAME_TYPE) {
				if (!wantsFrame) kept.push(sku)
				continue
			}
			kept.push(sku)
		}

		const list = [...kept]
		if (wantsEffect && look.effectSkuId) list.push(look.effectSkuId)
		if (wantsFrame && look.frameSkuId) list.push(look.frameSkuId)

		try {
			await send({ collectibles_sku_ids: list })
			if (wantsEffect) steps.push({ label: rowLabels.effect, ok: true })
			if (wantsFrame) steps.push({ label: rowLabels.frame, ok: true })
		} catch (error) {
			const note = describeError(error)
			if (wantsEffect) steps.push({ label: rowLabels.effect, ok: false, note })
			if (wantsFrame) steps.push({ label: rowLabels.frame, ok: false, note })
		}
	}

	if (steps.length === 0) {
		steps.push({
			label: 'Nothing copied',
			ok: false,
			note: 'Turn on at least one part he actually has',
		})
	}

	return steps
}
