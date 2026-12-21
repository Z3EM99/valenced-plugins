import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { PICKER_PATHS } from './config'
import { log } from './log'

/**
 * The phone's own photo picker.
 *
 * Discord keeps the picker in a module of its own. Its shape is not written
 * down anywhere, so the plugin looks for a function whose name reads like
 * picking, calls it, and takes whatever comes back: a uri, a list, or an
 * object holding one. When nothing answers, the settings say so and the link
 * field is what is left.
 */

export interface Picked {
	uri?: string
	note: string
}

function candidate(exports: any): ((...args: any[]) => any) | undefined {
	if (!exports) return undefined
	const names = ['pickImage', 'pickFile', 'openImagePicker', 'launchImageLibrary', 'pick']
	for (const name of names) {
		if (typeof exports[name] === 'function') return exports[name].bind(exports)
	}
	if (typeof exports.default === 'function') return exports.default
	for (const key of Object.keys(exports)) {
		if (typeof exports[key] === 'function' && /pick|choose|select|launch|open/i.test(key)) {
			return exports[key].bind(exports)
		}
	}
	return undefined
}

function uriFrom(result: any): string | undefined {
	if (!result) return undefined
	if (typeof result === 'string') return result.startsWith('file:') || result.startsWith('content:') || result.startsWith('http') ? result : undefined
	if (typeof result?.uri === 'string') return result.uri
	if (typeof result?.path === 'string') return result.path
	const list = Array.isArray(result) ? result : result?.assets ?? result?.files
	const first = Array.isArray(list) ? list[0] : undefined
	if (typeof first?.uri === 'string') return first.uri
	if (typeof first?.path === 'string') return first.path
	if (typeof first === 'string') return first
	return undefined
}

export async function pickPhoto(): Promise<Picked> {
	for (const path of PICKER_PATHS) {
		let exports: any
		try {
			const found = lookupModuleWithImportedPath<any>(path)
			if (!Array.isArray(found)) continue
			exports = found[0]
		} catch (error) {
			log(`picker ${path} lookup failed: ${(error as any)?.message ?? String(error)}`)
			continue
		}

		const pick = candidate(exports)
		if (!pick) {
			log(`picker ${path}: no picking function in ${Object.keys(exports ?? {}).join(',')}`)
			continue
		}

		try {
			const result = await pick({ type: 'image', mediaType: 'photo' })
			const uri = uriFrom(result)
			log(`picker ${path}: ${uri ? 'gave a picture' : 'gave nothing usable'}`)
			if (uri) return { uri, note: 'Chosen from the gallery' }
		} catch (error) {
			log(`picker ${path} failed: ${(error as any)?.message ?? String(error)}`)
		}
	}

	return { note: 'This build could not open the gallery' }
}
