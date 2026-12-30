/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The one place the plugin reaches the Valenced runtime.
 *
 * Nothing here is captured when the script loads: the client fills the `valenced`
 * global around the plugin's lifecycle, not necessarily before the script is
 * evaluated, and a value read too early stays undefined for good. Every export is a
 * lazy view that reads the global at the moment it is used.
 */

type Any = any

const root = (): Any => (globalThis as Any).valenced ?? {}

/** A live view of `valenced` at a path, resolved on every use. */
function lazy(path: string[]): Any {
	const read = (): Any => {
		let value: Any = root()
		for (const key of path) {
			if (value == null) return undefined
			value = value[key]
		}
		return value
	}

	const bound = new Map<PropertyKey, Any>()

	return new Proxy(function lazyValue() {} as Any, {
		get(_target, property) {
			const value = read()
			if (value == null) return undefined
			const member = value[property]
			if (typeof member !== 'function') return member
			if (bound.has(property)) return bound.get(property)
			const owner = member.bind(value)
			bound.set(property, owner)
			return owner
		},
		apply(_target, thisArg, args) {
			const value = read()
			return typeof value === 'function' ? value.apply(thisArg, args) : undefined
		},
	})
}

export const React: Any = lazy(['react', 'React'])
export const Stores: Any = lazy(['discord', 'flux', 'Stores'])
export const Clipboard: Any = lazy(['externals', 'ReactNativeClipboard', 'Clipboard'])
export const ToastActionCreators: Any = lazy(['discord', 'actions', 'ToastActionCreators'])
export const StyleSheet: Any = lazy(['react', 'ReactNative', 'StyleSheet'])
export const callNativeMethodSync: Any = lazy(['modules', 'native', 'callNativeMethodSync'])
export const getModules: Any = lazy(['modules', 'finders', 'getModules'])
export const withName: Any = lazy(['modules', 'finders', 'filters', 'withName'])
export const instead: Any = lazy(['patcher', 'instead'])

/**
 * A component resolved when React renders it, not when this module loads, so the
 * client's own view is what draws and a late runtime still gets a real component.
 */
function componentAt(path: string[], label: string): Any {
	const read = (): Any => {
		let value: Any = root()
		for (const key of path) {
			if (value == null) return undefined
			value = value[key]
		}
		return value
	}

	const Lazy = function LazyRuntimeComponent(props: Any) {
		const Real = read()
		if (Real == null) return null
		try {
			return React.createElement(Real, props)
		} catch {
			return null
		}
	}
	;(Lazy as Any).displayName = label
	return Lazy
}

export const View: Any = componentAt(['react', 'ReactNative', 'View'], 'RPView')
export const Text: Any = componentAt(['react', 'ReactNative', 'Text'], 'RPText')
export const Pressable: Any = componentAt(['react', 'ReactNative', 'Pressable'], 'RPPressable')
export const ScrollView: Any = componentAt(['react', 'ReactNative', 'ScrollView'], 'RPScrollView')

/** Builds a style sheet on first use, falling back to the plain object. */
export function styles<T extends object>(definition: T): T {
	let built: T | null = null
	const build = (): T => {
		if (built) return built
		try {
			built = (StyleSheet.create(definition) as T) ?? definition
		} catch {
			built = definition
		}
		return built
	}

	return new Proxy(definition, {
		get(_target, property) {
			return build()[property as keyof T]
		},
	}) as T
}
