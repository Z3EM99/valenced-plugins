import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'

export interface Insets {
	top: number
	bottom: number
	left: number
	right: number
	/** False when the provider could not be reached and the values are guesses. */
	known: boolean
}

/**
 * The screen's safe-area insets.
 *
 * The panel is a view laid over the login screen, so it owns its own spacing:
 * the status bar, a notch and the gesture bar are all its problem. The values
 * come from the app's own provider, which adapts to the device; when that
 * provider cannot be reached the guesses below keep the header off the status
 * bar and the last row off the gesture bar on any phone.
 */
export function useInsets(): Insets {
	try {
		const namespace = ReactNativeSafeAreaContext as any
		const hook =
			namespace?.useSafeAreaInsets ??
			namespace?.ReactNativeSafeAreaContext?.useSafeAreaInsets
		if (typeof hook === 'function') {
			const insets = hook()
			return {
				top: insets?.top ?? 24,
				bottom: insets?.bottom ?? 16,
				left: insets?.left ?? 0,
				right: insets?.right ?? 0,
				known: true,
			}
		}
	} catch {
		// Fall through to the guesses below.
	}
	return { top: 24, bottom: 16, left: 0, right: 0, known: false }
}
