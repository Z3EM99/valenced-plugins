/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The client's own modules, read when they are needed instead of when this file
 * loads.
 *
 * Two things about this build are true at once, and both are handled here:
 *
 * - `valenced` is not a global. The client evaluates every plugin bundle as
 *   `new Function('valenced', 'plugin', ...)` (Valenced,
 *   bundle/lib/plugins/src/_internal/script.ts), so the API is a parameter of
 *   this bundle's own scope. The ambient `const valenced` in the client's types
 *   exists for the type checker only, and `globalThis.valenced` is undefined
 *   unless the optional hidden-API plugin is installed. Reading the global is
 *   what 1.1.11 did: every read here came back undefined, and the settings page
 *   died on `React.useEffect` with "Cannot read property 'useEffect' of
 *   undefined".
 * - The client evaluates those bundles at startup, before its `init` phase, and
 *   some of these (discord.flux, components) do not exist yet. Capturing them at
 *   load time is what left 1.1.5 dead after a reload.
 */
declare const valenced: any

/** The plugin API: the parameter the client passes in, else the global. */
function api(): any {
	try {
		if (typeof valenced !== 'undefined' && valenced) return valenced
	} catch {
		// Not in scope at all; the global is the only thing left to try.
	}
	try {
		return (globalThis as any).valenced
	} catch {
		return undefined
	}
}

function read(path: string[]): any {
	try {
		let current: any = api()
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
