/*
 * Part of Copy Look, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The app's toast action creators refuse to be touched before its index module
 * is up. Importing them at the top of a file reads them while the plugin script
 * is being evaluated, which is too early and fails the whole plugin, so they are
 * read here, when a toast is actually shown.
 */
declare const valenced: any

export function openToast(key: string, props: Record<string, unknown>): void {
	try {
		const runtime = typeof valenced !== 'undefined' ? valenced : undefined
		runtime?.discord?.actions?.ToastActionCreators?.open?.(key, props)
	} catch {
		// A toast that cannot be shown is not worth an error.
	}
}
