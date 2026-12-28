/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The first thing this plugin loads. The pixel ratio and the screen size are
 * answered by a native module, and a plugin is loaded while the app is still
 * starting, before that module is up: asking then throws, and a throw at load
 * takes the whole app down with it. So both are wrapped once, here, before any
 * other file of this plugin runs, and answer a close guess instead of throwing.
 *
 * Nothing else is touched, and the wrapped functions behave exactly as before
 * whenever the device does answer.
 */
declare const valenced: any

function wrap(target: any, key: string, fallback: (value: number) => number): void {
	try {
		const original = target?.[key]
		if (typeof original !== 'function') return
		target[key] = function (value: number, ...rest: unknown[]) {
			try {
				return original.call(this, value, ...rest)
			} catch {
				return fallback(value)
			}
		}
	} catch {
		// A runtime that will not let this be wrapped is left as it is.
	}
}

try {
	const runtime = typeof valenced !== 'undefined' ? valenced : undefined
	const rn = runtime?.react?.ReactNative
	const pixelRatio = rn?.PixelRatio
	if (pixelRatio) {
		wrap(pixelRatio, 'getPixelSizeForLayoutSize', size => Math.round(size * 3))
		wrap(pixelRatio, 'roundToNearestPixel', size => Math.round(size))
	}
	const dimensions = rn?.Dimensions
	if (dimensions) {
		try {
			const original = dimensions.get
			if (typeof original === 'function') {
				dimensions.get = function (name: string, ...rest: unknown[]) {
					try {
						return original.call(this, name, ...rest)
					} catch {
						return { width: 360, height: 800, scale: 3, fontScale: 1 }
					}
				}
			}
		} catch {
			// Left as it is.
		}
	}
} catch {
	// Without the runtime object there is nothing to guard.
}
