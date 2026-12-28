/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * findAssetId, on this build, is Valenced's own asset registry lookup. An id it
 * does not know comes back undefined and the icon simply is not drawn.
 */
import { getAssetIdByName } from '@valenced/assets'
import { log } from '../log'

export function findAssetId(name: string): number | undefined {
	try {
		const id = (getAssetIdByName as unknown as (value: string) => number | undefined)(name)
		if (typeof id !== 'number') log(`asset ${name}: not on this build`)
		return typeof id === 'number' ? id : undefined
	} catch {
		return undefined
	}
}
