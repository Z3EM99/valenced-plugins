/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'

/**
 * The first of Discord's icon names this build actually has.
 *
 * A row asks for an icon by name, and a name this build does not carry would leave the row blank
 * (or throw while the page is drawn). Each row lists what it would like in order, and the first
 * that exists wins, so a build that renamed one still draws a full page.
 */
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
