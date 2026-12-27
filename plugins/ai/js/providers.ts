/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The five services, each with its own shape of request. Everything here is
 * plain fetch from the phone: the key goes to the service he picked and to
 * nobody else, and no request passes through a server of ours.
 */
import type { Language, Provider, Settings } from './store'

export const PROVIDER_LABELS: Array<[Provider, string]> = [
	['groq', 'Groq'],
	['gemini', 'Gemini'],
	['openai', 'OpenAI'],
	['cloudflare', 'Cloudflare'],
	['openrouter', 'OpenRouter'],
]

export const PROVIDER_NOTES: Record<Provider, string> = {
	groq: 'Fast, and a large free daily limit.',
	gemini: 'Google AI Studio key. Small free daily limit.',
	openai: 'Paid key from platform.openai.com.',
	cloudflare: 'Workers AI: needs the account ID as well as the token.',
	openrouter: 'Many models. The free ones are limited per day.',
}

const TIMEOUT_MS = 45000

type Any = Record<string, any>

/** What went wrong, in the one word the answer screen acts on. */
export type FailureKind = 'busy' | 'key' | 'model' | 'network' | 'empty' | 'other'

/** The error the plugin throws: a kind for the screen, a line for the log. */
export function aiError(kind: FailureKind, message: string): Error {
	const error = new Error(message) as Error & { kind: FailureKind }
	error.kind = kind
	return error
}

/** Which kind a service's answer is, from the status and the words it used. */
function kindFor(status: number, message: string): FailureKind {
	if (status === 401 || status === 403) return 'key'
	if (status === 404) return 'model'
	if (status === 429) return 'busy'
	if (status >= 500) return 'busy'
	if (/high demand|overloaded|over capacity|capacity|temporarily unavailable|rate limit|too many requests|quota/i.test(message)) {
		return 'busy'
	}
	return 'other'
}

async function request(url: string, init: Any): Promise<Any> {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
	try {
		const response = await fetch(url, { ...init, signal: controller.signal })
		const raw = await response.text()
		let body: Any = null
		try {
			body = raw ? JSON.parse(raw) : null
		} catch {
			body = raw
		}
		if (body?.success === false && Array.isArray(body?.errors)) {
			const first = body.errors[0]
			const said =
				typeof first?.message === 'string'
					? first.message
					: 'The service refused the request.'
			throw aiError(kindFor(response.status, said), said)
		}
		if (!response.ok) {
			const said = describeHttpError(response.status, body)
			throw aiError(kindFor(response.status, said), said)
		}
		return body ?? {}
	} catch (error) {
		const failure = error as Any
		if (failure?.name === 'AbortError') {
			throw aiError('network', 'The service did not answer in time.')
		}
		if (failure?.kind) throw error
		throw aiError('network', String(failure?.message ?? error))
	} finally {
		clearTimeout(timer)
	}
}

function describeHttpError(status: number, body: Any): string {
	const fromBody =
		typeof body?.error?.message === 'string'
			? body.error.message
			: typeof body?.error === 'string'
				? body.error
				: typeof body?.message === 'string'
					? body.message
					: ''
	if (status === 401 || status === 403) {
		return fromBody || 'The key was refused. Check it in the settings.'
	}
	if (status === 429) {
		return fromBody || 'The limit for this key is reached. Try later or switch provider.'
	}
	if (status === 404) {
		return fromBody || 'That model is not on this service any more. Pick another one.'
	}
	return fromBody || `The service answered ${status}.`
}

function languageRule(language: Language): string {
	if (language === 'en') return 'Answer in English.'
	if (language === 'ar') return 'Answer in Egyptian Arabic.'
	return 'Answer in the language of the message you are given.'
}

const SYSTEM =
	'You help the user inside a chat app. They send you either a message they typed or a message from someone else that they quoted. When they send a quoted message with no question of their own, answer that message or explain it. Be short and direct, in plain text.'

export interface AskInput {
	provider: Provider
	key: string
	accountId: string
	model: string
	language: Language
	/** The quoted message, when there is one. */
	quote: { author: string; content: string } | null
	/** The messages above the quoted one, oldest first. */
	above: Array<{ author: string; content: string }>
	/** What he typed, if anything. */
	typed: string
	/** The turns before this question, oldest first. */
	history: Array<{ role: 'user' | 'assistant'; content: string }>
}

/** The user turn: the quote and the typed text, in the order a person reads it. */
export function buildPrompt(input: AskInput): string {
	const parts: string[] = []
	if (input.above.length > 0) {
		parts.push(
			`Earlier in the chat:\n${input.above
				.map(line => `${line.author || 'someone'}: ${line.content}`)
				.join('\n')}`,
		)
	}
	if (input.quote) {
		parts.push(`${input.quote.author || 'Someone'} wrote: ${input.quote.content}`)
	}
	if (input.typed.trim()) parts.push(input.typed.trim())
	return parts.join('\n\n')
}

function missingKey(settings: Pick<Settings, 'provider'>): Error {
	return aiError(
		'key',
		settings.provider === 'cloudflare'
			? 'Cloudflare needs an account ID and a token. Add both in the plugin settings.'
			: 'No key yet. Add one in the plugin settings, then try again.',
	)
}

/** The answer as text, whatever shape the service wrapped it in. */
export async function ask(input: AskInput): Promise<string> {
	const prompt = buildPrompt(input)
	if (!prompt) throw aiError('other', 'There is nothing to ask about yet.')
	if (!input.key.trim()) throw missingKey(input)
	const system = `${SYSTEM} ${languageRule(input.language)}`

	if (input.provider === 'gemini') {
		const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
			input.model,
		)}:generateContent?key=${encodeURIComponent(input.key)}`
		const body = await request(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				systemInstruction: { parts: [{ text: system }] },
				contents: [
					...input.history.map(turn => ({
						role: turn.role === 'user' ? 'user' : 'model',
						parts: [{ text: turn.content }],
					})),
					{ role: 'user', parts: [{ text: prompt }] },
				],
				generationConfig: { temperature: 0.7, maxOutputTokens: 1024 },
			}),
		})
		const parts = body?.candidates?.[0]?.content?.parts
		const text = Array.isArray(parts)
			? parts.map((part: Any) => (typeof part?.text === 'string' ? part.text : '')).join('')
			: ''
		if (!text.trim()) {
			const reason = body?.candidates?.[0]?.finishReason
			throw aiError(
				reason === 'SAFETY' ? 'other' : 'empty',
				reason === 'SAFETY'
					? 'Gemini refused to answer that one (SAFETY).'
					: 'Gemini sent an empty answer.',
			)
		}
		return text.trim()
	}

	if (input.provider === 'openai') {
		const body = await request('https://api.openai.com/v1/responses', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				authorization: `Bearer ${input.key}`,
			},
			body: JSON.stringify({
				model: input.model,
				instructions: system,
				input: [
					...input.history.map(turn => ({
						role: turn.role,
						content: turn.content,
					})),
					{ role: 'user', content: prompt },
				],
				max_output_tokens: 1024,
			}),
		})
		const direct = typeof body?.output_text === 'string' ? body.output_text : ''
		if (direct.trim()) return direct.trim()
		const output: Any[] = Array.isArray(body?.output) ? body.output : []
		const text = output
			.filter(item => item?.type === 'message' && Array.isArray(item?.content))
			.flatMap(item => item.content)
			.map((part: Any) => (typeof part?.text === 'string' ? part.text : ''))
			.join('')
		if (!text.trim()) throw aiError('empty', 'OpenAI sent an empty answer.')
		return text.trim()
	}

	if (input.provider === 'cloudflare') {
		if (!input.accountId.trim()) throw missingKey(input)
		const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
			input.accountId.trim(),
		)}/ai/run/${input.model}`
		const body = await request(url, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				authorization: `Bearer ${input.key}`,
			},
			body: JSON.stringify({
				messages: [
					{ role: 'system', content: system },
					...input.history,
					{ role: 'user', content: prompt },
				],
			}),
		})
		const result = body?.result
		const choice = result?.choices?.[0]?.message?.content
		if (typeof choice === 'string' && choice.trim()) return choice.trim()
		if (typeof result?.response === 'string' && result.response.trim()) {
			return result.response.trim()
		}
		if (typeof result === 'string' && result.trim()) return result.trim()
		throw aiError('empty', 'Cloudflare sent an empty answer.')
	}

	const base =
		input.provider === 'groq'
			? 'https://api.groq.com/openai/v1/chat/completions'
			: 'https://openrouter.ai/api/v1/chat/completions'
	const body = await request(base, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: `Bearer ${input.key}`,
		},
		body: JSON.stringify({
			model: input.model,
			messages: [
				{ role: 'system', content: system },
				...input.history,
				{ role: 'user', content: prompt },
			],
			temperature: 0.7,
			max_tokens: 1024,
		}),
	})
	const text = body?.choices?.[0]?.message?.content
	if (typeof text !== 'string' || !text.trim()) {
		throw aiError('empty', 'The service sent an empty answer.')
	}
	return text.trim()
}

/** The models this key can use, for the picker. */
export async function listModels(
	provider: Provider,
	key: string,
	accountId = '',
): Promise<string[]> {
	if (provider === 'groq') {
		const body = await request('https://api.groq.com/openai/v1/models', {
			method: 'GET',
			headers: { authorization: `Bearer ${key}` },
		})
		const ids = Array.isArray(body?.data)
			? body.data.map((model: Any) => model?.id).filter(isText)
			: []
		return ids.sort()
	}

	if (provider === 'openai') {
		const body = await request('https://api.openai.com/v1/models', {
			method: 'GET',
			headers: { authorization: `Bearer ${key}` },
		})
		const ids = Array.isArray(body?.data)
			? body.data.map((model: Any) => model?.id).filter(isText)
			: []
		return ids.filter(isChatModel).sort()
	}

	if (provider === 'cloudflare') {
		if (!accountId.trim()) {
			throw aiError('key', 'Cloudflare needs the account ID before the models can be listed.')
		}
		const body = await request(
			`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
				accountId.trim(),
			)}/ai/models/search?per_page=100`,
			{ method: 'GET', headers: { authorization: `Bearer ${key}` } },
		)
		const models: Any[] = Array.isArray(body?.result) ? body.result : []
		return models
			.filter(model => {
				const task = model?.task?.id
				return typeof task !== 'string' || task.includes('text-generation')
			})
			.map(model => (typeof model?.name === 'string' ? model.name : ''))
			.filter(isText)
			.sort()
	}

	if (provider === 'openrouter') {
		const body = await request('https://openrouter.ai/api/v1/models', {
			method: 'GET',
		})
		const ids = Array.isArray(body?.data)
			? body.data.map((model: Any) => model?.id).filter(isText)
			: []
		// The free ones first: they are what a key with no credit can use.
		return ids.sort((a: string, b: string) => {
			const free = Number(b.endsWith(':free')) - Number(a.endsWith(':free'))
			return free !== 0 ? free : a.localeCompare(b)
		})
	}

	const body = await request(
		`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=200`,
		{ method: 'GET' },
	)
	const models: Any[] = Array.isArray(body?.models) ? body.models : []
	return models
		.filter(model => {
			const methods = model?.supportedGenerationMethods
			return Array.isArray(methods) ? methods.includes('generateContent') : true
		})
		.map(model =>
			typeof model?.name === 'string' ? model.name.replace(/^models\//, '') : '',
		)
		.filter(isText)
}

/** Leaves out the models that answer with sound or a picture, not text. */
function isChatModel(id: string): boolean {
	return !/^(whisper|tts|dall-e|text-embedding|omni-moderation|gpt-image|sora|babbage|davinci|gpt-3\.5-turbo-instruct)/i.test(
		id,
	)
}

function isText(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0
}
