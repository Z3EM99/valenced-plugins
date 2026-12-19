/**
 * What the plugin points at. Both are plain constants on purpose: the plugin
 * has no settings page.
 */

/**
 * The patched Phoenix APK, hosted as a release asset on his own GitHub. This is
 * the universal build: armeabi-v7a and arm64-v8a in one file.
 */
export const APK_URL =
	'https://github.com/Z3EM99/phoenix/releases/download/phoenix-360.7-com-phoenix-v2/phoenix-com-universal.apk'

/**
 * What Android is asked to open for Phoenix. The patched build carries this
 * scheme; it is the only way a plugin can start another app, because plugin JS
 * cannot launch a package by name.
 */
export const OPEN_LINK = 'phoenixlaunch://open'

export const VERSION = '1.0.9'
