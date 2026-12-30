import { atPath } from './client'
import { Fonts, LanguageTokens, fontById } from './fonts'
import { previewFamilyOf } from './preview'
import type { FontLanguage } from './fonts'

export const PluginId = 'com.z3em99.font-test'

/** The plugin that holds every installed plugin's registered packs. */
const ThemesPluginId = 'valenced.settings.themes'

/** Where a font came from: one of ours, or a pack another plugin registered. */
type Source =
	| { kind: 'own'; id: string }
	| { kind: 'pack'; plugin: string; group: string; pack: string }

export interface FontEntry {
	key: string
	name: string
	family: string
	/** Display name of the plugin the font comes from. */
	plugin: string
	languages: FontLanguage[]
	/** Set when the pack declared no language we recognise. */
	undeclared?: boolean
	source: Source
}

interface StoreLike {
	themesStore?: { getState?: () => any }
	previewFontFamilyOf?: (
		plugin: string,
		group: string,
		pack: string,
	) => string | undefined
}

/**
 * The themes plugin's store, which holds every registered pack. Read off the
 * global Valenced API rather than imported: the bundler rewrites imported
 * symbols inside member expressions, and an import here came out as a broken
 * property chain on a module his build does not expose, which threw on the
 * first paint. Read defensively, so a missing module just means our six.
 */
function themesStore(): StoreLike | undefined {
	try {
		const root = (globalThis as any)?.valenced
		const plugins = root?.hidden?.plugins?.internal?.pList
		const plugin = plugins?.get?.(ThemesPluginId)
		const store = plugin?.api?.themesInternal?.store
		if (store) return store
	} catch {
		// Fall through to the in-scope read below.
	}
	// The script runs inside the client's own function, so `valenced` is in scope even when it is
	// not on the global object. Same path, read the other way.
	return atPath(['hidden', 'plugins', 'internal', 'pList'])?.get?.(ThemesPluginId)?.api
		?.themesInternal?.store
}

/** Families are drawn lazily: one native call each, on the row that needs it. */
const faces = new Map<string, string | undefined>()

export function faceOf(entry: FontEntry): string | undefined {
	if (faces.has(entry.key)) return faces.get(entry.key)

	let face: string | undefined
	try {
		if (entry.source.kind === 'own') {
			const font = fontById(entry.source.id)
			face = font ? previewFamilyOf(font) : undefined
		} else {
			const store = themesStore()
			const { plugin, group, pack } = entry.source
			face = store?.previewFontFamilyOf?.(plugin, group, pack)
		}
	} catch {
		face = undefined
	}

	faces.set(entry.key, face)
	return face
}

/** Every font any installed plugin brings, ours first. */
export function fontEntries(): FontEntry[] {
	const entries: FontEntry[] = Fonts.map(font => ({
		key: `own/${font.id}`,
		name: font.name,
		family: font.family,
		plugin: 'Font Test',
		languages: font.languages,
		source: { kind: 'own', id: font.id },
	}))

	const store = themesStore()
	const state = store?.themesStore?.getState?.()
	const groups: Record<string, Record<string, any>> = state?.groups ?? {}
	const providers: Record<string, any> = state?.providers ?? {}

	for (const pluginId of Object.keys(groups)) {
		if (pluginId === PluginId) continue

		const pluginGroups = groups[pluginId] ?? {}
		const pluginName: string = providers[pluginId]?.name ?? pluginId

		for (const groupId of Object.keys(pluginGroups)) {
			const packs: Record<string, any> = pluginGroups[groupId]?.fontPacks ?? {}

			for (const packId of Object.keys(packs)) {
				const pack = packs[packId] ?? {}
				const description: string = pack.description ?? ''
				const languages = languagesIn(description)

				entries.push({
					key: `${pluginId}/${groupId}/${packId}`,
					name: pack.name ?? packId,
					family: familyIn(description, pack.name ?? packId),
					plugin: pluginName,
					languages,
					undeclared: languages.length === 0,
					source: { kind: 'pack', plugin: pluginId, group: groupId, pack: packId },
				})
			}
		}
	}

	return entries
}

/** Languages a pack names in its own description, in the order it names them. */
function languagesIn(description: string): FontLanguage[] {
	return LanguageTokens.filter(([token]) => description.includes(token)).map(
		([, language]) => language,
	)
}

/** The family a pack's description names first, falling back to its name. */
function familyIn(description: string, fallback: string): string {
	const head = description.split('·')[0]?.trim()
	if (!head || head.length > 40) return fallback
	return head
}
