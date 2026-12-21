import { FileModule } from '@valenced/discord/native'
import { NativeModules } from 'react-native'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { ReactNative } from '@valenced/react'
import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { PICKER_PATHS } from './config'
import { log } from './log'

/**
 * The phone's own photo picker.
 *
 * Discord keeps the image picker inside the app, and it is not on the list of
 * modules Valenced hands out by name. Profile Actions reaches Discord's file
 * module the same way: by asking for a module that owns a known function. The
 * picker is found by the names its functions must carry, whichever module holds
 * them, and every route that was tried is written to the log, so a build that
 * cannot pick says exactly where it looked.
 */

/**
 * Discord's own photo picker, called exactly the way dxckie-cell's plugins call
 * it (shared/pickImage.ts in dxckie-cell/valenced-plugins, used by
 * override-user-banners, override-user-nameplates, discord-editor and
 * clyde-editor): the native module is `NativeModules.ImagePickerManager`, the
 * method is `launchImageLibrary(options, callback)`, it answers through a
 * callback rather than a promise, and the native side needs the full options
 * object Discord itself passes or it throws.
 */
const PICKER_OPTIONS = {
	mediaType: 'photo',
	videoQuality: 'high',
	quality: 1,
	maxWidth: 0,
	maxHeight: 0,
	includeBase64: false,
	cameraType: 'back',
	selectionLimit: 1,
	saveToPhotos: false,
	durationLimit: 0,
	includeExtra: false,
	presentationStyle: 'pageSheet',
	selection: [],
	useNewIOSPicker: true,
	forceGetContent: false,
	enableAndroidPhotoPicker: false,
}

function imagePicker(): any {
	try {
		return (NativeModules as any)?.ImagePickerManager
	} catch {
		return undefined
	}
}

export interface Picked {
	uri?: string
	note: string
}

type Any = Record<string, any>

/** The filter builder's typings only know Discord's known prop sets. */
const anyProps = withProps as unknown as (props: string, ...rest: string[]) => any

const PICKER_PROPS = [
	'launchImageLibraryAsync',
	'launchImageLibrary',
	'openImagePicker',
	'showImagePicker',
	'openMediaPicker',
	'pickImage',
]

const PICKER_FUNCTIONS = [
	'launchImageLibraryAsync',
	'launchImageLibrary',
	'openImagePicker',
	'showImagePicker',
	'openMediaPicker',
	'pickImage',
	'pickPhoto',
]

function findFunction(exports: any): ((...args: any[]) => any) | undefined {
	if (!exports) return undefined
	for (const name of PICKER_FUNCTIONS) {
		if (typeof exports[name] === 'function') return exports[name].bind(exports)
	}
	if (typeof exports.default === 'function') return exports.default
	for (const key of Object.keys(exports)) {
		if (typeof exports[key] === 'function' && /pick|choose|select|launch/i.test(key)) {
			return exports[key].bind(exports)
		}
	}
	return undefined
}

function uriFrom(result: any): string | undefined {
	if (!result) return undefined
	if (typeof result === 'string') {
		return /^(file|content|http)/.test(result) ? result : undefined
	}
	if (typeof result?.uri === 'string') return result.uri
	if (typeof result?.path === 'string') return result.path
	const list = Array.isArray(result) ? result : (result?.assets ?? result?.files ?? result?.images)
	const first = Array.isArray(list) ? list[0] : undefined
	if (typeof first?.uri === 'string') return first.uri
	if (typeof first?.path === 'string') return first.path
	if (typeof first === 'string') return first
	return undefined
}

/** Every route the plugin knows, and what each one gave. */
export function diagnose(): string[] {
	const lines: string[] = []

	for (const path of PICKER_PATHS) {
		const short = path.split('/').pop()
		try {
			const found = lookupModuleWithImportedPath<any>(path)
			if (Array.isArray(found)) {
				const keys = Object.keys(found[0] ?? {})
				lines.push(`module ${short}: ${keys.length ? keys.join(',') : 'no exports'}`)
			} else {
				lines.push(`module ${short}: not loaded`)
			}
		} catch (error) {
			lines.push(`module ${short}: ${(error as any)?.message ?? String(error)}`)
		}
	}

	for (const prop of PICKER_PROPS) {
		try {
			const found = lookupModule(anyProps(prop)) as Any[]
			const module = found?.[0]
			if (module) {
				const keys = Object.keys(module)
				lines.push(`by ${prop}: ${keys.slice(0, 8).join(',') || 'no exports'}`)
			} else {
				lines.push(`by ${prop}: no module`)
			}
		} catch (error) {
			lines.push(`by ${prop}: ${(error as any)?.message ?? String(error)}`)
		}
	}

	try {
		const modules = (ReactNative as any)?.NativeModules ?? {}
		const names = Object.keys(modules).filter(name => /picker|image|camera|media/i.test(name))
		lines.push(`native modules: ${names.join(',') || 'none matching'}`)
	} catch (error) {
		lines.push(`native modules: ${(error as any)?.message ?? String(error)}`)
	}

	return lines
}

/** Whether this build really has a picker. The gallery row only shows when it
 *  does, so the plugin never offers a button that cannot work. */
export function pickerFound(): boolean {
	if (typeof imagePicker()?.launchImageLibrary === 'function') return true
	try {
		for (const prop of PICKER_PROPS) {
			const found = lookupModule(anyProps(prop)) as Any[]
			const module = found?.[0]
			if (module && findFunction(module)) return true
		}
	} catch {
		// Nothing there.
	}
	try {
		const modules = (ReactNative as any)?.NativeModules ?? {}
		for (const name of Object.keys(modules)) {
			if (!/picker/i.test(name)) continue
			const module = modules[name]
			const pick =
				module?.launchImageLibrary ??
				module?.launchImageLibraryAsync ??
				module?.openImagePicker ??
				module?.showImagePicker
			if (typeof pick === 'function') return true
		}
	} catch {
		// Nothing there.
	}
	return false
}

export async function pickPhoto(): Promise<Picked> {
	// 1. Discord's own picker, the one that is proven to work on his phone.
	const manager = imagePicker()
	if (typeof manager?.launchImageLibrary === 'function') {
		try {
			const result: any = await new Promise((done) =>
				manager.launchImageLibrary(PICKER_OPTIONS, done),
			)
			if (result?.errorCode || result?.errorMessage) {
				log(`picker said: ${result.errorMessage ?? result.errorCode}`)
			} else {
				const asset = result?.assets?.[0] ?? result
				const uri: string | undefined = asset?.uri ?? asset?.path
				if (uri && !result?.didCancel && !result?.cancelled) {
					log('picker: a picture was chosen')
					return { uri, note: 'Chosen from the gallery' }
				}
				log('picker: closed without a picture')
				return { note: 'No picture chosen' }
			}
		} catch (error) {
			log(`picker threw: ${(error as any)?.message ?? String(error)}`)
		}
	} else {
		log('picker: this build has no ImagePickerManager')
	}

	// 2. A module that carries the picker's own function name.
	for (const prop of PICKER_PROPS) {
		try {
			const found = lookupModule(anyProps(prop)) as Any[]
			const module = found?.[0]
			if (!module) continue
			const pick = findFunction(module)
			if (!pick) continue
			try {
				const result = await pick({ mediaType: 'photo', selectionLimit: 1 })
				const uri = uriFrom(result)
				log(`picker by ${prop}: ${uri ? 'gave a picture' : 'gave nothing usable'}`)
				if (uri) return { uri, note: 'Chosen from the gallery' }
			} catch (error) {
				log(`picker by ${prop} failed: ${(error as any)?.message ?? String(error)}`)
			}
		} catch (error) {
			log(`picker lookup ${prop} failed: ${(error as any)?.message ?? String(error)}`)
		}
	}

	// 2. A native module that looks like a picker.
	try {
		const modules = (ReactNative as any)?.NativeModules ?? {}
		for (const name of Object.keys(modules)) {
			if (!/picker/i.test(name)) continue
			const module = modules[name]
			const pick =
				module?.launchImageLibrary ??
				module?.launchImageLibraryAsync ??
				module?.openImagePicker ??
				module?.showImagePicker
			if (typeof pick !== 'function') continue
			try {
				const result = await pick.call(module, { mediaType: 'photo' })
				const uri = uriFrom(result)
				log(`picker ${name}: ${uri ? 'gave a picture' : 'gave nothing usable'}`)
				if (uri) return { uri, note: 'Chosen from the gallery' }
			} catch (error) {
				log(`picker ${name} failed: ${(error as any)?.message ?? String(error)}`)
			}
		}
	} catch {
		// Nothing there.
	}

	// 3. A file written by the user is still a file: the documents folder is
	// readable, so the link field stays as the honest fallback.
	try {
		const constants = (FileModule as Any)?.getConstants?.()
		if (constants?.DocumentsDirPath) log(`documents folder: ${constants.DocumentsDirPath}`)
	} catch {
		// Not important.
	}

	return { note: 'This build could not open the gallery' }
}
