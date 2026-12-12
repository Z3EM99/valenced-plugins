export type SortMode = 'name' | 'newest'

type ListEntry = { id: string; name: string; version: string }

export function sortedEntries<T extends ListEntry>(entries: readonly T[], dates: Record<string, string>, order: SortMode): T[] {
	return [...entries].sort((a, b) => {
		if (order === 'newest') {
			const left = Date.parse(dates[`${a.id}@${a.version}`] ?? '')
			const right = Date.parse(dates[`${b.id}@${b.version}`] ?? '')
			if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return right - left
			if (Number.isFinite(left) !== Number.isFinite(right)) return Number.isFinite(left) ? -1 : 1
		}
		return a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id)
	})
}
