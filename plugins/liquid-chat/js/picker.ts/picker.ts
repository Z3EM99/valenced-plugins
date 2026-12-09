import { lookupModule } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'

/**
 * Valenced has no image-picker API of its own. Discord's own picker is a plain
 * module in the app bundle, so it is looked up the same way the message bar is.
 * The lookup and the callback are both guarded: a settings row that throws
 * takes the whole plugin row down with it.
 */
const withImagePicker = createFilterGenerator(
	(_args, _id, exports: any) =>
		typeof exports?.launchImageLibrary === 'function' ||
		typeof exports?.default?.launchImageLibrary === 'function',
	() => 'com.z3em99.liquid-chat.imagePicker',
	FilterScopes.Initialized,
)

/** The picked file as a uri, whatever shape the picker answers in. */
function firstUri(result: any): string | null {
	if (!result) return null
	if (typeof result === 'string') return result
	if (typeof result.uri === 'string') return result.uri
	if (typeof result.path === 'string') return result.path
	for (const list of [result.assets, result.files, result.selected, result.media]) {
		if (Array.isArray(list) && list.length > 0) {
			const uri = firstUri(list[0])
			if (uri) return uri
		}
	}
	if (Array.isArray(result) && result.length > 0) return firstUri(result[0])
	return null
}

/**
 * Opens the phone's photo picker. Returns null when it opened, or a short
 * reason when this build of Discord has no picker the plugin can reach.
 */
export function pickImage(onPicked: (uri: string) => void): string | null {
	try {
		const found: any = lookupModule(withImagePicker() as any)
		const exports: any = found?.[0]
		const picker =
			typeof exports?.launchImageLibrary === 'function'
				? exports
				: typeof exports?.default?.launchImageLibrary === 'function'
					? exports.default
					: null

		if (!picker) {
			return 'This build of Discord has no photo picker the plugin can reach.'
		}

		picker.launchImageLibrary({ mediaType: 'photo' }, (result: any) => {
			try {
				const uri = firstUri(result)
				if (uri) onPicked(uri)
			} catch {
				// A picker callback that throws must not reach the settings screen.
			}
		})

		return null
	} catch (error) {
		return String(error)
	}
}
