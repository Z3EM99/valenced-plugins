/*
 * Part of Message Bubbles, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The one place the plugin reaches the Valenced runtime. The build inlines
 * everything else, so every runtime value is read from the `valenced` global
 * once, here, and the rest of the plugin imports it from this file. Kept
 * tolerant of a missing piece so a settings screen still draws on a build where
 * something has moved.
 */

type Any = any

const V: Any = (globalThis as Any).valenced ?? {}

export const valenced: Any = V
export const React: Any = V.react?.React
export const RN: Any = V.react?.ReactNative ?? {}
export const jsxRuntime: Any = V.react?.ReactJSXRuntime
export const isValidElement: Any = V.react?.React?.isValidElement
export const cloneElement: Any = V.react?.React?.cloneElement
export const getModules: Any = V.modules?.finders?.getModules
export const createFilterGenerator: Any =
	V.modules?.finders?.filters?.createFilterGenerator
export const FilterScopes: Any = V.modules?.finders?.filters?.FilterScopes
export const filters: Any = V.modules?.finders?.filters ?? {}
export const instead: Any = V.patcher?.instead
export const Stores: Any = V.discord?.flux?.Stores ?? {}
export const ToastActionCreators: Any = V.discord?.actions?.ToastActionCreators
export const Design: Any = V.discord?.design?.Design
export const Clipboard: Any = V.externals?.ReactNativeClipboard?.Clipboard

/** A view, text or pressable that falls back to nothing when RN is missing. */
export const View: Any = RN.View ?? (() => null)
export const Text: Any = RN.Text ?? (() => null)
export const Pressable: Any = RN.Pressable ?? RN.TouchableOpacity ?? (() => null)
export const ScrollView: Any = RN.ScrollView ?? (() => null)
export const Image: Any = RN.Image ?? (() => null)
export const Switch: Any = RN.Switch ?? (() => null)
export const Modal: Any = RN.Modal ?? (() => null)
export const TextInput: Any = RN.TextInput ?? (() => null)
export const StyleSheet: Any = RN.StyleSheet ?? { create: (s: Any) => s, absoluteFill: {} }
export const PanResponder: Any = RN.PanResponder
export const Dimensions: Any = RN.Dimensions

/**
 * Builds a style sheet, and falls back to the plain object if the client's
 * StyleSheet is missing or refuses it, so a style never stops the plugin from
 * loading.
 */
export function styles<T extends object>(definition: T): T {
	try {
		return (StyleSheet.create(definition) as T) ?? definition
	} catch {
		return definition
	}
}
