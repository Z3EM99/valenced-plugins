/**
 * Where the sign-in screen lives, and what this build is.
 */

/** Discord's first screen while signed out, found by module path. */
export const WELCOME_PATH = 'modules/auth/native/components/Welcome.tsx'

/** Modules that hold the phone's own photo picker, tried in this order. */
export const PICKER_PATHS = [
	'utils/native/FilePickerUtils.tsx',
	'utils/native/ImageUtils.tsx',
]

export const ID = 'com.z3em99.login-look'
export const VERSION = '1.0.5'
