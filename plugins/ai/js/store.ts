/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */

export type Provider = 'groq' | 'gemini' | 'openrouter'
export type Language = 'auto' | 'en' | 'ar'
export type Context = 'message' | 'above'

export interface Settings {
	/** Which service answers. */
	provider: Provider
	/** His own key for that service. Kept on the phone, in the plugin's own storage. */
	apiKey: string
	/** The model chosen for each provider, so switching back keeps the old choice. */
	models: Record<Provider, string>
	/** What language the answer comes back in. */
	language: Language
	/** How much of the chat travels with the message. */
	context: Context
}

export const DEFAULT_MODELS: Record<Provider, string> = {
	groq: 'openai/gpt-oss-120b',
	gemini: 'gemini-helium',
	openrouter: 'z-ai/glm-5.3:free',
}

export const DEFAULTS: Settings = {
	provider: 'groq',
	apiKey: '',
	models: { ...DEFAULT_MODELS },
	language: 'auto',
	context: 'message',
}

const PROVIDERS: Provider[] = ['groq', 'gemini', 'openrouter']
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
		models: {
			groq: text(models.groq) || DEFAULT_MODELS.groq,
			gemini: text(models.gemini) || DEFAULT_MODELS.gemini,
			openrouter: text(models.openrouter) || DEFAULT_MODELS.openrouter,
		},
		language: LANGUAGES.includes(saved.language as Language)
			? (saved.language as Language)
			: DEFAULTS.language,
		context: CONTEXTS.includes(saved.context as Context)
			? (saved.context as Context)
			: DEFAULTS.context,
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
