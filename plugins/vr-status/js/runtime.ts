/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The client's own modules, read when they are needed instead of when this file
 * loads.
 *
 * That matters: the client evaluates plugin bundles at startup, before its
 * `init` phase, and some of these (discord.flux, components) do not exist yet.
 * Capturing them at load time is what left 1.1.5 dead after a reload: the bundle
 * threw while loading, so the client disabled the plugin, while turning it on by
 * hand worked because by then everything exists.
 */
function read(path: string[]): any {
	try {
		let current: any = (globalThis as any).valenced
		for (const key of path) {
			if (current == null) return undefined
			current = current[key]
		}
		return current
	} catch {
		// A module that refuses to be read this early is simply not there yet.
		return undefined
	}
}

/** React, from the client. */
export function react(): any {
	return read(['react', 'React'])
}

/** The system browser. */
export function linking(): any {
	return read(['react', 'ReactNative', 'Linking'])
}

/** React Native itself, for the screens this plugin draws. */
export function native(): any {
	return read(['react', 'ReactNative'])
}

/** Foreground and background changes. */
export function appState(): any {
	return read(['react', 'ReactNative', 'AppState'])
}

/** The client's settings rows and page components. */
export function design(): any {
	return read(['discord', 'design', 'Design'])
}

export function component(name: string): any {
	return read(['components', name])
}

/** The client's own stores, used only by the diagnostics. */
export function flux(): any {
	return read(['discord', 'flux'])
}

export function clipboard(): any {
	return read(['externals', 'ReactNativeClipboard', 'Clipboard'])
}

export function toasts(): any {
	return read(['discord', 'actions', 'ToastActionCreators'])
}
