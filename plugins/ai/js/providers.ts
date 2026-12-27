/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The three services, each with its own shape of request. Everything here is
 * plain fetch from the phone: the key goes to the service he picked and to
 * nobody else, and no request passes through a server of ours.
 */
import { log } from './log'
import type { Language, Provider } from './store'

export const PROVIDER_LABELS: Array<[Provider, string]> = [
	['groq', 'Groq'],
	['gemini', 'Gemini'],
	['openrouter', 'OpenRouter'],
]

export const PROVIDER_NOTES: Record<Provider, string> = {
	groq: 'Fast, and a large free daily limit.',
	gemini: 'Google AI Studio key. Small free daily limit.',
	openrouter: 'Many models. The free ones are limited per day.',
}

const TIMEOUT_MS = 45000

type Any = Record<string, any>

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
		if (!response.ok) {
			throw new Error(describeHttpError(response.status, body))
		}
		return body ?? {}
	} catch (error) {
		const failure = error as Any
		if (failure?.name === 'AbortError') {
			throw new Error('The service did not answer in time. Try again.')
		}
		throw error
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
	model: string
	language: Language
	/** The quoted message, when there is one. */
	quote: { author: string; content: string } | null
	/** The messages above the quoted one, oldest first. */
	above: Array<{ author: string; content: string }>
	/** What he typed, if anything. */
	typed: string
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
		parts.push(
			`${input.quote.author || 'Someone'} wrote: ${input.quote.content}`,
		)
	}
	if (input.typed.trim()) parts.push(input.typed.trim())
	return parts.join('\n\n')
}

/** The answer as text, whatever shape the service wrapped it in. */
export async function ask(input: AskInput): Promise<string> {
	const prompt = buildPrompt(input)
	if (!prompt) throw new Error('There is nothing to ask about yet.')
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
				contents: [{ role: 'user', parts: [{ text: prompt }] }],
				generationConfig: { temperature: 0.7, maxOutputTokens: 1024 },
			}),
		})
		const parts = body?.candidates?.[0]?.content?.parts
		const text = Array.isArray(parts)
			? parts.map((part: Any) => (typeof part?.text === 'string' ? part.text : '')).join('')
			: ''
		if (!text.trim()) {
			const reason = body?.candidates?.[0]?.finishReason
			throw new Error(
				reason === 'SAFETY'
					? 'Gemini refused to answer that one.'
					: 'Gemini sent an empty answer.',
			)
		}
		return text.trim()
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
				{ role: 'user', content: prompt },
			],
			temperature: 0.7,
			max_tokens: 1024,
		}),
	})
	const text = body?.choices?.[0]?.message?.content
	if (typeof text !== 'string' || !text.trim()) {
		throw new Error('The service sent an empty answer.')
	}
	return text.trim()
}

/** The models this key can use, for the picker. */
export async function listModels(provider: Provider, key: string): Promise<string[]> {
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
		.map(model => (typeof model?.name === 'string' ? model.name.replace(/^models\//, '') : ''))
		.filter(isText)
}

function isText(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0
}

export function noteModels(provider: Provider, count: number): void {
	log(`${provider}: ${count} model${count === 1 ? '' : 's'} listed`)
}
