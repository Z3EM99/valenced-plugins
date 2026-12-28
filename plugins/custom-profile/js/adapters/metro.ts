/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * findByProps, answered by Valenced's module finder.
 */
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'

type Any = Record<string, any>

export function findByProps(...props: string[]): Any | undefined {
	try {
		return lookupModule(withProps(...props))[0] as Any | undefined
	} catch {
		return undefined
	}
}

export function findByPropsAll(...props: string[]): Any[] {
	try {
		return (lookupModule(withProps(...props)) as unknown as Any[]) ?? []
	} catch {
		return []
	}
}
