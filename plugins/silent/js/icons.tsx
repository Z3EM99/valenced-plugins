/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'

/** The first of Discord's icon components that this build actually has. */
function iconName(names: string[]): string | undefined {
	for (const name of names) {
		try {
			if (lookupGeneratedIconComponent(name)) return name
		} catch {
			// Try the next name.
		}
	}
	return undefined
}

/** One of Discord's own row icons, sized and tinted the way its lists draw them. */
export function RowIcon({ names }: { names: string[] }) {
	const name = iconName(names)
	if (!name) return null
	return <TableRowAssetIcon name={name} />
}

/** The plugin's own icon, for the chat bar button. */
export function PluginIcon() {
	const name = iconName(['BellSlashIcon', 'BellIcon'])
	if (!name) return null
	const Icon = lookupGeneratedIconComponent(name)
	return Icon ? <Icon size="sm" /> : null
}
