/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The client's own modules, reached the way the client hands them over: one
 * global object. Nothing is imported from the app at runtime, so the bundle is
 * a single script with no imports at all.
 */
const v = ((globalThis as any).valenced ?? {}) as any

export const React: any = v.react?.React
export const ReactNative: any = v.react?.ReactNative
export const Design: any = v.discord?.design?.Design
export const Page: any = v.components?.Page
export const TableRowAssetIcon: any = v.components?.TableRowAssetIcon
export const ToastActionCreators: any = v.discord?.actions?.ToastActionCreators
export const Clipboard: any = v.externals?.ReactNativeClipboard?.Clipboard
export const Flux: any = v.discord?.flux

/** The system browser, through the app's own React Native module. */
export const Linking: any = v.react?.ReactNative?.Linking
