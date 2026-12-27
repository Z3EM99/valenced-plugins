/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

export type Provider = 'groq' | 'gemini' | 'openai' | 'cloudflare' | 'openrouter'
export type Language = 'auto' | 'en' | 'ar'

/** One line of the conversation, as it is stored. */
export interface StoredMessage {
	id: string
	role: 'user' | 'ai'
	text: string
	at: number
	quote?: { author: string; content: string }
	failed?: boolean
}
export type Context = 'message' | 'above'

export interface Settings {
	/** Which service answers. */
	provider: Provider
	/** His own key for that service. Kept on the phone, in the plugin's own storage. */
	apiKey: string
	/** Cloudflare asks for the account as well as the token. */
	accountId: string
	/** The model chosen for each provider, so switching back keeps the old choice. */
	models: Record<Provider, string>
	/** What language the answer comes back in. */
	language: Language
	/** How much of the chat travels with the message. */
	context: Context
	/** The AI row above the DM list. */
	dmRow: boolean
	/** The conversation, kept between sessions. */
	thread: StoredMessage[]
}

export const DEFAULT_MODELS: Record<Provider, string> = {
	groq: 'openai/gpt-oss-120b',
	gemini: 'gemini-helium',
	openai: 'gpt-6-luna',
	cloudflare: '@cf/google/gemma-4-26b-a4b-it',
	openrouter: 'z-ai/glm-5.3:free',
}

export const DEFAULTS: Settings = {
	provider: 'groq',
	apiKey: '',
	accountId: '',
	models: { ...DEFAULT_MODELS },
	language: 'auto',
	context: 'message',
	dmRow: true,
	thread: [],
}

const PROVIDERS: Provider[] = ['groq', 'gemini', 'openai', 'cloudflare', 'openrouter']
const LANGUAGES: Language[] = ['auto', 'en', 'ar']
const CONTEXTS: Context[] = ['message', 'above']

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let storage: any = null

export function bind(next: unknown): void {
	storage = next
}

export function settings(): Settings {
	const saved = (storage?.cache ?? {}) as Partial<Settings>
	const models = (saved.models ?? {}) as Partial<Record<Provider, string>>
	return {
		provider: PROVIDERS.includes(saved.provider as Provider)
			? (saved.provider as Provider)
			: DEFAULTS.provider,
		apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : DEFAULTS.apiKey,
		accountId:
			typeof saved.accountId === 'string' ? saved.accountId : DEFAULTS.accountId,
		models: {
			groq: text(models.groq) || DEFAULT_MODELS.groq,
			gemini: text(models.gemini) || DEFAULT_MODELS.gemini,
			openai: text(models.openai) || DEFAULT_MODELS.openai,
			cloudflare: text(models.cloudflare) || DEFAULT_MODELS.cloudflare,
			openrouter: text(models.openrouter) || DEFAULT_MODELS.openrouter,
		},
		language: LANGUAGES.includes(saved.language as Language)
			? (saved.language as Language)
			: DEFAULTS.language,
		context: CONTEXTS.includes(saved.context as Context)
			? (saved.context as Context)
			: DEFAULTS.context,
		dmRow: typeof saved.dmRow === 'boolean' ? saved.dmRow : DEFAULTS.dmRow,
		thread: Array.isArray(saved.thread) ? saved.thread : DEFAULTS.thread,
	}
}

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : ''
}

/** Reads the settings and redraws when they change. */
export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}

/** The model in use right now. */
export function currentModel(): string {
	const current = settings()
	return current.models[current.provider] || DEFAULT_MODELS[current.provider]
}
