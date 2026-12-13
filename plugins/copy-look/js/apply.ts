/**
 * Writes a look onto his own account.
 *
 * Nothing here runs until he presses Apply and confirms. Each part is its own
 * request, so a part Discord refuses is reported on its own and never takes the
 * rest of the copy down with it.
 *
 * The write goes through Discord's own save where this build exposes it, so the
 * route and the method are Discord's and never guessed here. Every attempt is
 * written to the run log, which the sheet can copy out.
 */

import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import {
	EFFECT_TYPE,
	FRAME_TYPE,
	type Look,
	currentUser,
	isMember,
	ownCollectibles,
	avatarUrl,
	bannerUrl,
	profileBannerHash,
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
	bio: boolean
	pronouns: boolean
	status: boolean
	nameStyles: boolean
}

export interface Step {
	label: string
	ok: boolean
	/** Not a failure: something he does not own, said plainly. */
	info?: boolean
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
	bio: 'Bio',
	pronouns: 'Pronouns',
	status: 'Status',
	nameStyles: 'Name style',
} as const

/** Everything this run tried, in order, for the Copy log button. */
export const runLog: string[] = []

export function clearLog() {
	runLog.length = 0
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** How long Discord asked us to wait, in ms, when a request was rate limited. */
function retryAfter(error: unknown): number | undefined {
	const body = (error as Any)?.body
	const value = body?.retry_after ?? body?.retryAfter
	if (typeof value === 'number' && value > 0) return Math.min(value * 1000, 6000)
	return undefined
}

function note(line: string) {
	runLog.push(line)
}

interface Writer {
	name: string
	send: (body: Any) => Promise<unknown>
}

/**
 * Discord's account save, resolved when Apply is pressed. Different builds
 * expose it in different modules, so this asks for each shape by name and
 * records what it found instead of failing silently.
 */
function findWriter(): Writer | { error: string } {
	const tried: string[] = []

	// 1. The save the profile editor's Save button calls.
	let direct: Writer | undefined
	try {
		getModules(
			withProps<Any>('saveProfileAndAccountRequest'),
			module => {
				if (direct) return
				const call = module?.saveProfileAndAccountRequest
				if (typeof call === 'function') {
					direct = {
						name: 'saveProfileAndAccountRequest',
						send: body => call(body, {}),
					}
				}
			},
			{ max: 10 },
		)
	} catch (error) {
		tried.push(`saveProfileAndAccountRequest: ${String(error)}`)
	}
	if (direct) {
		note(`writer: ${direct.name}`)
		return direct
	}
	tried.push('saveProfileAndAccountRequest: not found')

	// 2. The older account save, same module family.
	let legacy: Writer | undefined
	try {
		getModules(
			withProps<Any>('saveAccountChanges'),
			module => {
				if (legacy) return
				const call = module?.saveAccountChanges
				if (typeof call === 'function') {
					legacy = {
						name: 'saveAccountChanges',
						send: body => call(body, false),
					}
				}
			},
			{ max: 10 },
		)
	} catch (error) {
		tried.push(`saveAccountChanges: ${String(error)}`)
	}
	if (legacy) {
		note(`writer: ${legacy.name}`)
		return legacy
	}
	tried.push('saveAccountChanges: not found')

	// 3. Discord's HTTP layer with the account url read from its own constants.
	let client:
		| { patch?: (options: Any) => Promise<unknown> }
		| undefined
	try {
		const found = lookupModule(withProps('HTTP', 'patch'))[0] as
			| { HTTP?: { patch?: (options: Any) => Promise<unknown> } }
			| undefined
		client = found?.HTTP
	} catch (error) {
		tried.push(`HTTP: ${String(error)}`)
	}

	if (typeof client?.patch === 'function') {
		const patch = client.patch.bind(client)
		let url: string | undefined
		try {
			getModules(
				withProps<Any>('Endpoints'),
				module => {
					if (url) return
					for (const candidate of [module?.ME, module?.Endpoints?.ME]) {
						if (typeof candidate === 'string' && candidate.startsWith('/')) {
							url = candidate
							return
						}
					}
				},
				{ max: 20 },
			)
		} catch {
			// Fall through to the documented path below.
		}

		const target = url ?? '/users/@me'
		note(`writer: HTTP.patch ${target}`)
		return {
			name: `HTTP.patch ${target}`,
			send: body => patch({ url: target, body, oldFormErrors: true }),
		}
	}
	tried.push('HTTP.patch: not found')

	return { error: tried.join('; ') }
}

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
		const code = typeof body.code === 'number' ? ` [${body.code}]` : ''
		if (message && detail) return `${message}${code} (${detail})`
		if (message) return `${message}${code}`
		if (detail) return detail
	}
	const message = failure?.message
	if (typeof message === 'string' && message) {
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

/** The custom status setter, if this build exposes one. */
function statusSetter(): ((status: Any | null) => Promise<unknown>) | null {
	for (const name of ['setCustomStatus', 'updateCustomStatus']) {
		try {
			const found = lookupModule(withProps(name))[0] as Any
			const call = found?.[name]
			if (typeof call === 'function') {
				note(`status setter: ${name}`)
				return (status: Any | null) => call(status)
			}
		} catch {
			// Try the next name.
		}
	}
	return null
}

export interface ApplyOptions {
	/** When a part he does not own is refused, clear his own one instead of mixing. */
	clearUnowned: boolean
}

export async function applyLook(
	look: Look,
	choices: Choices,
	options: ApplyOptions = { clearUnowned: false },
): Promise<Step[]> {
	const steps: Step[] = []
	clearLog()

	const me = currentUser()
	const userId = me?.id
	if (typeof userId !== 'string') {
		return [{ label: 'Profile', ok: false, note: 'No signed-in account' }]
	}
	note(`account: ${userId}`)

	const writer = findWriter()
	if ('error' in writer) {
		note(`no writer: ${writer.error}`)
		return [
			{
				label: 'Discord',
				ok: false,
				note: `No account save found. Looked for ${writer.error}`,
			},
		]
	}

	let sent = 0

	const send = async (body: Any, label: string) => {
		// A burst of writes is what gets a later one dropped, so they are spaced.
		if (sent++ > 0) await sleep(200)
		note(`${label}: ${JSON.stringify(body).slice(0, 240)}`)
		try {
			const result = await writer.send(body)
			note(`${label}: ok`)
			return result
		} catch (error) {
			note(`${label}: failed - ${describeError(error)}`)
			throw error
		}
	}

	const copyImage = async (
		label: string,
		hash: string,
		url: (force: 'png' | 'gif') => string,
		field: string,
	) => {
		const animated = hash.startsWith('a_')
		try {
			const uri = await imageDataUri(url(animated ? 'gif' : 'png'))
			await send({ [field]: uri }, label)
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
				await send({ [field]: uri }, `${label} (still)`)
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

	const setOrClear = async (
		label: string,
		body: Any,
		clearBody: Any,
		has: boolean,
		clearNote = 'nothing on this profile, so yours was cleared',
	) => {
		if (has) {
			try {
				await send(body, label)
				steps.push({ label, ok: true })
				return
			} catch (error) {
				steps.push({ label, ok: false, note: describeError(error) })
				return
			}
		}
		try {
			await send(clearBody, `${label} (clear)`)
			steps.push({ label, ok: true, info: true, note: clearNote })
		} catch (error) {
			steps.push({ label, ok: false, note: describeError(error) })
		}
	}

	if (choices.avatar) {
		if (look.avatarHash) {
			await copyImage(
				rowLabels.avatar,
				look.avatarHash,
				force => avatarUrl(look.userId, look.avatarHash, 512, force) ?? '',
				'avatar',
			)
		} else {
			await setOrClear(rowLabels.avatar, {}, { avatar: null }, false)
		}
	}

	if (choices.colour) {
		const body: Any = {}
		if (typeof look.accentColor === 'number') body.accent_color = look.accentColor
		if (look.themeColors && look.themeColors.length > 0) {
			body.theme_colors = look.themeColors
		}
		await setOrClear(
			rowLabels.colour,
			body,
			{ accent_color: null, theme_colors: null },
			Object.keys(body).length > 0,
		)
	}

	if (choices.bio) {
		await setOrClear(
			rowLabels.bio,
			{ bio: look.bio },
			{ bio: '' },
			look.bio.length > 0,
		)
	}

	if (choices.pronouns) {
		await setOrClear(
			rowLabels.pronouns,
			{ pronouns: look.pronouns },
			{ pronouns: '' },
			look.pronouns.length > 0,
		)
	}

	if (choices.nameStyles) {
		const styles = look.nameStyles ?? {}
		const body: Any = {}
		const fontId = styles.fontId ?? styles.font_id
		const effectId = styles.effectId ?? styles.effect_id
		const colors = styles.colors ?? styles.display_name_colors
		if (typeof fontId === 'number') body.display_name_font_id = fontId
		if (typeof effectId === 'number') body.display_name_effect_id = effectId
		if (Array.isArray(colors)) body.display_name_colors = colors
		await setOrClear(
			rowLabels.nameStyles,
			body,
			{
				display_name_font_id: null,
				display_name_effect_id: null,
				display_name_colors: null,
			},
			Object.keys(body).length > 0,
		)
	}

	if (choices.status) {
		const setter = statusSetter()
		if (!setter) {
			note('status: no setter in this build')
			steps.push({
				label: rowLabels.status,
				ok: false,
				note: 'this build has no status setter a plugin can reach',
			})
		} else if (look.status) {
			try {
				await setter({
					text: look.status.text,
					emoji_name: look.status.emojiName,
					emoji_id: look.status.emojiId,
				})
				note('status: ok')
				steps.push({ label: rowLabels.status, ok: true })
			} catch (error) {
				steps.push({
					label: rowLabels.status,
					ok: false,
					note: describeError(error),
				})
			}
		} else {
			try {
				await setter(null)
				note('status: cleared')
				steps.push({
					label: rowLabels.status,
					ok: true,
					info: true,
					note: 'nothing on this profile, so yours was cleared',
				})
			} catch (error) {
				steps.push({
					label: rowLabels.status,
					ok: false,
					note: describeError(error),
				})
			}
		}
	}

	const copySku = async (label: string, field: string, sku: string | null) => {
		if (!sku) {
			try {
				await send({ [field]: null }, `${label} (clear)`)
				steps.push({
					label,
					ok: true,
					info: true,
					note: 'nothing on this profile, so yours was cleared',
				})
			} catch (error) {
				steps.push({ label, ok: false, note: describeError(error) })
			}
			return
		}

		try {
			await send({ [field]: sku }, label)
			steps.push({ label, ok: true })
			return
		} catch (error) {
			const failure = describeError(error)
			if (options.clearUnowned) {
				try {
					await send({ [field]: null }, `${label} (cleared)`)
					steps.push({
						label,
						ok: true,
						info: true,
						note: 'you do not own it, so it was cleared',
					})
					return
				} catch {
					// Fall through to the refusal below.
				}
			}
			steps.push({ label, ok: false, note: failure })
		}
	}

	if (choices.decoration) {
		await copySku(rowLabels.decoration, 'avatar_decoration_sku_id', look.decorationSkuId)
	}

	if (choices.nameplate) {
		await copySku(rowLabels.nameplate, 'nameplate_sku_id', look.nameplateSkuId)
	}

	if (choices.tag) {
		if (!look.guild?.guildId) {
			try {
				await send({ primary_guild_id: null }, `${rowLabels.tag} (clear)`)
				steps.push({
					label: rowLabels.tag,
					ok: true,
					info: true,
					note: 'no tag on this profile, so yours was cleared',
				})
			} catch (error) {
				steps.push({
					label: rowLabels.tag,
					ok: false,
					note: describeError(error),
				})
			}
		} else if (!isMember(look.guild.guildId)) {
			note('tag: not a member')
			steps.push({
				label: rowLabels.tag,
				ok: false,
				note: 'you are not in that server',
			})
		} else {
			try {
				await send({ primary_guild_id: look.guild.guildId }, rowLabels.tag)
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

	const wantsEffect = choices.effect
	const wantsFrame = choices.frame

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
			await send({ collectibles_sku_ids: list }, 'effect and frame')
			const clearNote = 'nothing on this profile, so yours was cleared'
			if (wantsEffect) {
				steps.push(
					look.effectSkuId
						? { label: rowLabels.effect, ok: true }
						: { label: rowLabels.effect, ok: true, info: true, note: clearNote },
				)
			}
			if (wantsFrame) {
				steps.push(
					look.frameSkuId
						? { label: rowLabels.frame, ok: true }
						: { label: rowLabels.frame, ok: true, info: true, note: clearNote },
				)
			}
		} catch (error) {
			const failure = describeError(error)
			const refuse = () => {
				if (wantsEffect) {
					steps.push({ label: rowLabels.effect, ok: false, note: failure })
				}
				if (wantsFrame) {
					steps.push({ label: rowLabels.frame, ok: false, note: failure })
				}
			}

			// With the setting on, a part he does not own is cleared rather than
			// left in place next to the copied one, so the look is never mixed.
			if (!options.clearUnowned) {
				refuse()
			} else {
				const cleared = kept.length > 0 ? [...kept] : []
				try {
					await send({ collectibles_sku_ids: cleared }, 'clear unowned')
					const note = 'you do not own it, so it was cleared'
					if (wantsEffect) {
						steps.push({ label: rowLabels.effect, ok: true, info: true, note })
					}
					if (wantsFrame) {
						steps.push({ label: rowLabels.frame, ok: true, info: true, note })
					}
				} catch {
					refuse()
				}
			}
		}
	}

	// The banner goes last: it is the largest body, and a write after it used to
	// leave the app showing a profile without it. It is also read back, so a
	// banner Discord did not keep is retried at a smaller size instead of
	// looking like it worked.
	if (choices.banner && !look.bannerHash) {
		try {
			await send({ banner: null }, `${rowLabels.banner} (clear)`)
			steps.push({
				label: rowLabels.banner,
				ok: true,
				info: true,
				note: 'nothing on this profile, so yours was cleared',
			})
		} catch (error) {
			steps.push({
				label: rowLabels.banner,
				ok: false,
				note: describeError(error),
			})
		}
	}

	if (choices.banner && look.bannerHash) {
		const before = await profileBannerHash(userId)
		let done = false

		for (const size of [600, 512, 480]) {
			try {
				const uri = await imageDataUri(
					bannerUrl(look.userId, look.bannerHash, size, 'png') ?? '',
				)
				await sleep(400)
				await send({ banner: uri }, `Banner ${size}`)
				const after = await profileBannerHash(userId)
				if (after === undefined || after !== before) {
					steps.push({ label: rowLabels.banner, ok: true })
					done = true
					break
				}
				note(`banner ${size}: Discord kept the old one`)
			} catch (error) {
				note(`banner ${size}: failed - ${describeError(error)}`)
				const wait = retryAfter(error)
				if (wait) {
					note(`banner ${size}: waiting ${wait}ms as Discord asked`)
					await sleep(wait)
				}
			}
		}

		if (!done) {
			steps.push({
				label: rowLabels.banner,
				ok: false,
				note: 'Discord did not keep the banner',
			})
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
