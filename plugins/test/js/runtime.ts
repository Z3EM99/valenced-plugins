/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The one place the plugin reaches the Valenced runtime.
 *
 * Nothing here is captured when the script loads. The client fills the
 * `valenced` global around the plugin's lifecycle, not necessarily before the
 * script is evaluated, and a value read too early stays undefined for good - that
 * is what made the settings screen reach for a hook on undefined. So every export
 * is a lazy view that reads the global at the moment it is used, and functions are
 * bound once and cached so a component keeps the same identity between renders.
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

export const valenced: Any = lazy([])
export const React: Any = lazy(['react', 'React'])
export const RN: Any = lazy(['react', 'ReactNative'])
export const jsxRuntime: Any = lazy(['react', 'ReactJSXRuntime'])
export const isValidElement: Any = lazy(['react', 'React', 'isValidElement'])
export const cloneElement: Any = lazy(['react', 'React', 'cloneElement'])
export const getModules: Any = lazy(['modules', 'finders', 'getModules'])
export const filters: Any = lazy(['modules', 'finders', 'filters'])
export const createFilterGenerator: Any = lazy([
	'modules',
	'finders',
	'filters',
	'createFilterGenerator',
])
export const FilterScopes: Any = lazy(['modules', 'finders', 'filters', 'FilterScopes'])
export const instead: Any = lazy(['patcher', 'instead'])
export const after: Any = lazy(['patcher', 'after'])
export const before: Any = lazy(['patcher', 'before'])
export const native: Any = lazy(['modules', 'native'])
export const Stores: Any = lazy(['discord', 'flux', 'Stores'])
export const Tokens: Any = lazy(['discord', 'common', 'tokens'])
export const processColor: Any = lazy(['react', 'ReactNative', 'processColor'])
export const ToastActionCreators: Any = lazy(['discord', 'actions', 'ToastActionCreators'])
export const Design: Any = lazy(['discord', 'design', 'Design'])
export const Clipboard: Any = lazy(['externals', 'ReactNativeClipboard', 'Clipboard'])

/**
 * A component that is resolved when React renders it, not when this module
 * loads. It is a real function component, so React gets a stable type and the
 * client's own View is what actually draws; handing React the lazy view itself
 * would leave it with something it cannot render, which is how a settings screen
 * ends up blank.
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

export const View: Any = componentAt(['react', 'ReactNative', 'View'], 'MBView')
export const Text: Any = componentAt(['react', 'ReactNative', 'Text'], 'MBText')
export const Pressable: Any = componentAt(['react', 'ReactNative', 'Pressable'], 'MBPressable')
export const ScrollView: Any = componentAt(['react', 'ReactNative', 'ScrollView'], 'MBScrollView')
export const Image: Any = componentAt(['react', 'ReactNative', 'Image'], 'MBImage')
export const Switch: Any = componentAt(['react', 'ReactNative', 'Switch'], 'MBSwitch')
export const Modal: Any = componentAt(['react', 'ReactNative', 'Modal'], 'MBModal')
export const TextInput: Any = componentAt(['react', 'ReactNative', 'TextInput'], 'MBTextInput')
export const StyleSheet: Any = lazy(['react', 'ReactNative', 'StyleSheet'])
export const PanResponder: Any = lazy(['react', 'ReactNative', 'PanResponder'])
export const Dimensions: Any = lazy(['react', 'ReactNative', 'Dimensions'])

/**
 * Builds a style sheet on first use, not when the script loads, so a client that
 * fills the runtime late still gets real styles. Falls back to the plain object
 * if StyleSheet is missing or refuses it.
 */
/**
 * The real object at a path, not the lazy view of it. Patching needs the real
 * object: a patch applied to a lazy view would land on the view and never reach
 * the client's own function.
 */
export function real(path: string[]): Any {
	let value: Any = root()
	for (const key of path) {
		if (value == null) return undefined
		value = value[key]
	}
	return value
}

/** Which parts of the runtime are not there yet, named for the log. */
export function missingRuntime(): string[] {
	const wanted: [string, string[]][] = [
		['react', ['react', 'React']],
		['View', ['react', 'ReactNative', 'View']],
		['Text', ['react', 'ReactNative', 'Text']],
		['Pressable', ['react', 'ReactNative', 'Pressable']],
		['ScrollView', ['react', 'ReactNative', 'ScrollView']],
		['StyleSheet', ['react', 'ReactNative', 'StyleSheet']],
		['PanResponder', ['react', 'ReactNative', 'PanResponder']],
		['getModules', ['modules', 'finders', 'getModules']],
		['createFilterGenerator', ['modules', 'finders', 'filters', 'createFilterGenerator']],
		['instead', ['patcher', 'instead']],
		['Stores', ['discord', 'flux', 'Stores']],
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
