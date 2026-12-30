import { bridge, constants } from './client'
import type { FontDefinition } from './fonts'

/** The native side of the Themes API, which any plugin can call while it runs. */
declare module '@valenced/modules/native' {
	interface NativeMethods {
		'valenced.themes.previewFont': [[json: string], null]
	}
}

export const PluginId = 'com.z3em99.font-test'

/**
 * React Native can only draw in a font the native side has been handed a family
 * for. Valenced keeps one namespace for that, the same one its own Themes screen
 * uses, so a name here can never collide with a family the app asks for.
 */
const PreviewPrefix = 'valenced-themes-preview:'

/** Families registered this session, so a redraw does not register again. */
const registered = new Map<string, string>()

function nameFor(font: FontDefinition): string {
	return `${PreviewPrefix}${encodeURIComponent(PluginId)}/font-test/${font.id}`
}

/**
 * Registers the font with React Native and returns the family name to put in a
 * `fontFamily` style. Undefined when the native side refuses, in which case the
 * text still draws, just in the phone's own font.
 */
export function previewFamilyOf(font: FontDefinition): string | undefined {
	const known = registered.get(font.id)
	if (known) return known

	try {
		// Read now, not at load: the client's modules are not up when the script is evaluated.
		const call = bridge()?.callNativeMethodSync
		const distDir = constants()?.pluginDistDirFor
		if (typeof call !== 'function' || typeof distDir !== 'function') return undefined
		const root = distDir(PluginId)
		const variants = font.files.map(file => ({
			path: `${root}/${file.path}`,
			weight: file.weight,
			italic: false,
			...(file.axes ? { axes: file.axes } : {}),
		}))
		const name = nameFor(font)

		call('valenced.themes.previewFont', [JSON.stringify({ name, variants })])
		registered.set(font.id, name)
		return name
	} catch {
		return undefined
	}
}
