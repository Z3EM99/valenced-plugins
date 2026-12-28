/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The safe-area numbers the ported screen lays itself out with. They are read
 * from the runtime's own safe-area module when it has one, and are zero when it
 * does not, so a missing module never stops the screen from drawing.
 */
import { Dimensions } from 'react-native'

declare const valenced: any

export interface EdgeInsets {
	top: number
	bottom: number
	left: number
	right: number
}

function safeAreaModule(): any {
	try {
		const runtime = typeof valenced !== 'undefined' ? valenced : undefined
		return runtime?.externals?.ReactNativeSafeAreaContext
	} catch {
		return undefined
	}
}

export function useEdgeInsets(): EdgeInsets {
	try {
		const module = safeAreaModule()
		const insets = module?.useSafeAreaInsets?.()
		if (insets && typeof insets.top === 'number') {
			return { top: insets.top, bottom: insets.bottom, left: insets.left, right: insets.right }
		}
	} catch {
		// No safe-area provider above this screen.
	}
	return { top: 0, bottom: 0, left: 0, right: 0 }
}

/** The width a row has to lay itself out in, with the text scale taken off. */
export function layoutWidth(width: number, fontScale = 1): number {
	const scale = typeof fontScale === 'number' && fontScale > 0 ? fontScale : 1
	return width / scale
}

/** Room under the last row for the fixed bar, plus the system's own inset. */
export function bottomBarPadding(insets: EdgeInsets, extra = 0): number {
	return (insets?.bottom ?? 0) + extra + 12
}

export const screenWidth = () => Dimensions.get('window').width
