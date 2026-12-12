/**
 * What the last Settings tree looked like, as the row builder saw it.
 *
 * Discord's settings carry ids ("PluginsTree"); the plugin's saved removals
 * carry the titles people read ("Build Status"). The blocklist only speaks ids,
 * so the builder records the pairing here while it has both.
 */
export const treeIndex = {
	labelToIds: new Map<string, string[]>(),
	titleToId: new Map<string, string>(),
	ids: new Set<string>(),
	/** The exact Set the list handed the builder, for the Copy log. */
	appBlocklist: null as Set<string> | null,
}

/** The app's id for something the plugin saved, whether it saved id or title. */
export function resolveSettingId(value: string): string | undefined {
	if (!value) return undefined
	if (treeIndex.ids.has(value)) return value
	return treeIndex.titleToId.get(value)
}
