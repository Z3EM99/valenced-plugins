/*
 * Part of Test, free software under the GNU General Public License, version 3 or
 * later. See the LICENSE file at the repository root.
 *
 * Every reach into the Valenced runtime is a lazy view: the client fills the
 * `valenced` global around the plugin's lifecycle, so a value read while the
 * script loads can stay undefined for good.
 */

type Any = any

const root = (): Any => (globalThis as Any).valenced ?? {}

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


/**
 * A component resolved when React renders it, not when this module loads: the
 * client fills its own components in late, and a lazy view handed to React is
 * something React cannot render.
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

export const valenced: Any = lazy([])
export const React: Any = lazy(['react', 'React'])
export const ScrollView: Any = componentAt(['react', 'ReactNative', 'ScrollView'], 'TestScrollView')
export const getModules: Any = lazy(['modules', 'finders', 'getModules'])
export const filters: Any = lazy(['modules', 'finders', 'filters'])
export const instead: Any = lazy(['patcher', 'instead'])
export const after: Any = lazy(['patcher', 'after'])
export const before: Any = lazy(['patcher', 'before'])
export const Stores: Any = lazy(['discord', 'flux', 'Stores'])
export const Design: Any = lazy(['discord', 'design', 'Design'])
export const Page: Any = componentAt(['components', 'Page'], 'TestPage')
export const Clipboard: Any = lazy(['externals', 'ReactNativeClipboard', 'Clipboard'])
export const ToastActionCreators: Any = lazy(['discord', 'actions', 'ToastActionCreators'])

/** The real object at a path, not the lazy view of it. Patching needs the real one. */
export function real(path: string[]): Any {
	let value: Any = root()
	for (const key of path) {
		if (value == null) return undefined
		value = value[key]
	}
	return value
}

/** The client's own module-by-imported-path finder, when this build has it. */
export function byImportedPath(path: string): Any {
	const finder = real(['discord', 'utils', 'modules', 'finders', 'lookupModuleWithImportedPath'])
	if (typeof finder !== 'function') return undefined
	try {
		const found = finder(path)
		return Array.isArray(found) ? found[0] : found
	} catch {
		return undefined
	}
}

/** Which parts of the runtime are not there, named for the log. */
export function missingRuntime(): string[] {
	const wanted: [string, string[]][] = [
		['react', ['react', 'React']],
		['getModules', ['modules', 'finders', 'getModules']],
		['filters', ['modules', 'finders', 'filters']],
		['instead', ['patcher', 'instead']],
		['Design', ['discord', 'design', 'Design']],
	]
	const missing: string[] = []
	for (const [label, path] of wanted) {
		let value: Any = root()
		for (const key of path) {
			if (value == null) break
			value = value[key]
		}
		if (value == null) missing.push(label)
	}
	return missing
}
