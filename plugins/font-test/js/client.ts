/**
 * The client's own modules, read when they are needed instead of when the script is loaded.
 *
 * The client evaluates the script before its own modules are up: react's jsx runtime is an
 * `export let` that stays undefined until Discord's jsx runtime module is found, so a read at load
 * time freezes undefined forever. Every read here happens at render or call time, and every one of
 * them is guarded, so a module that is not there yet leaves the page plain instead of throwing -
 * and a throw while the client is loading the script is a plugin it disables and saves off.
 */

declare const valenced: any

/** A value off the client's object, or undefined when any step of the path is missing. */
export function atPath(path: string[]): any {
	try {
		let value: any = valenced
		for (const key of path) {
			if (value == null) return undefined
			value = value[key]
		}
		return value
	} catch {
		return undefined
	}
}

export const react = () => atPath(['react', 'React'])
export const reactNative = () => atPath(['react', 'ReactNative'])
export const jsxRuntime = () => atPath(['react', 'ReactJSXRuntime'])
export const page = () => atPath(['components', 'Page'])
export const stores = () => atPath(['discord', 'flux', 'Stores'])
export const bridge = () => atPath(['modules', 'native'])
export const constants = () => atPath(['plugins', 'constants'])
