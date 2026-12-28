/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * createStyles and the text variants the ported screen uses. createStyles hands
 * back a hook, exactly as the screen expects, so its call sites are unchanged.
 */
import { useMemo } from 'react'
import { StyleSheet } from 'react-native'

export const TextStyleSheet: Record<string, Record<string, unknown>> = {
	'text-xxs/semibold': { fontSize: 10, fontWeight: '600' },
	'text-xxs/medium': { fontSize: 10, fontWeight: '500' },
	'text-xs/medium': { fontSize: 12, fontWeight: '500' },
	'text-xs/semibold': { fontSize: 12, fontWeight: '600' },
	'text-xs/bold': { fontSize: 12, fontWeight: '700' },
	'text-sm/medium': { fontSize: 14, fontWeight: '500' },
	'text-sm/semibold': { fontSize: 14, fontWeight: '600' },
	'text-md/medium': { fontSize: 16, fontWeight: '500' },
	'text-md/semibold': { fontSize: 16, fontWeight: '600' },
	'text-lg/semibold': { fontSize: 18, fontWeight: '600' },
	'text-lg/bold': { fontSize: 18, fontWeight: '700' },
}

export function createStyles<T extends Record<string, Record<string, unknown>>>(sheets: T) {
	const compiled = StyleSheet.create(sheets as never) as unknown as T
	return function useStyles(): T {
		return useMemo(() => compiled, [])
	}
}
