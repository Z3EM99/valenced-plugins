/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The three messages above the quoted one, when he asks for them. Read through
 * the app's own request module, so it is the same session the app already has.
 */
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'

type Any = Record<string, any>

interface Http {
	get(options: Any): Promise<{ body?: Any }>
}

const TIMEOUT_MS = 12000

let looked = false
let cachedHttp: Http | undefined
let cachedUrl: ((channelId: string) => string) | undefined

function http(): Http | undefined {
	if (looked) return cachedHttp
	looked = true
	try {
		const found = lookupModule(withProps('HTTP', 'patch'))[0] as Any | undefined
		cachedHttp = found?.HTTP as Http | undefined
	} catch (error) {
		noteError('http lookup', error)
	}
	return cachedHttp
}

function messagesUrl(): ((channelId: string) => string) | undefined {
	if (cachedUrl) return cachedUrl
	try {
		const found = lookupModule(withProps('Endpoints', 'ME'))[0] as Any | undefined
		const build = found?.Endpoints?.MESSAGES
		if (typeof build === 'function') cachedUrl = build as (id: string) => string
	} catch (error) {
		noteError('endpoints lookup', error)
	}
	return cachedUrl
}

function withTimeout<T>(work: Promise<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('no answer in time')), TIMEOUT_MS)
		work.then(
			value => {
				clearTimeout(timer)
				resolve(value)
			},
			error => {
				clearTimeout(timer)
				reject(error)
			},
		)
	})
}

export interface AboveLine {
	author: string
	content: string
}

/** The messages just above `messageId`, oldest first. Empty when it cannot be read. */
export async function messagesAbove(
	channelId: string | null,
	messageId: string | null,
	limit = 3,
): Promise<AboveLine[]> {
	if (!channelId || !messageId) return []
	const client = http()
	if (!client?.get) {
		log('context: the app request module was not found')
		return []
	}
	const build = messagesUrl()
	const url = build ? build(channelId) : `/channels/${channelId}/messages`
	try {
		const answer = await withTimeout(
			client.get({ url, query: { before: messageId, limit } }),
		)
		const list: Any[] = Array.isArray(answer?.body) ? answer.body : []
		const lines = list
			.slice()
			.reverse()
			.map(message => ({
				author:
					(typeof message?.author?.globalName === 'string' && message.author.globalName) ||
					(typeof message?.author?.username === 'string' && message.author.username) ||
					'',
				content: typeof message?.content === 'string' ? message.content : '',
			}))
			.filter(line => line.content.trim().length > 0)
		log(`context: ${lines.length} message(s) above`)
		return lines
	} catch (error) {
		noteError('context', error)
		return []
	}
}
