/*
 * Part of Custom Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'

/** The first of Discord's icon names this build actually has. */
export function iconName(names: string[]): string | undefined {
	for (const name of names) {
		try {
			if (lookupGeneratedIconComponent(name)) return name
		} catch {
			// Try the next name.
		}
	}
	return undefined
}
