/**
 * The stored layout, and the pure helpers that apply it to Discord's settings
 * list. Nothing in here touches React or Discord, so it is safe to import from
 * anywhere in the plugin.
 */

export type HiddenRow = { group: string; id: string }

export interface Settings {
	/** Group labels, in the order he wants them. */
	groups: string[]
	/** Per group label, the order of the rows inside it. */
	rows: Record<string, string[]>
	/** Group labels he removed from the list. */
	hiddenGroups: string[]
	/** Single rows he removed from the list. */
	hiddenRows: HiddenRow[]
	/** Rows he brought back while their group stays removed. */
	shownRows: HiddenRow[]
	/** Whether Discord's Settings screen is in edit mode right now. */
	editMode: boolean
	/** Which palette the plugin draws in; 'auto' follows Appearance. */
	theme?: 'onyx' | 'dark' | 'ash' | 'light'
	/** The last settings list the plugin saw, so the editor works before Settings opens. */
	sectionsSnapshot?: Section[]
	/** Whether he has seen the animated guide once already. */
	guideSeen?: boolean
	/** The last error the plugin saw, kept so it can be copied in one tap. */
	lastError?: string
	/** When that error was recorded. */
	lastErrorAt?: string
}

/** The version this file ships with, for the copied log. */
export const VERSION = '1.0.11'

export const DefaultSettings: Settings = {
	groups: [],
	rows: {},
	hiddenGroups: [],
	hiddenRows: [],
	shownRows: [],
	editMode: false,
	theme: 'dark',
}

/** One group in Discord's settings list: a title plus the rows under it. */
import { resolveSettingId } from './tree'

export interface Section {
	label?: unknown
	settings?: unknown
	[key: string]: unknown
}

const SEP = '\u0000'

export const labelOf = (section: Section | undefined): string =>
	typeof section?.label === 'string' ? section.label : ''

/**
 * Valenced's own group: the row that opens its settings and the row that opens
 * the plugin list. Hiding either one would take away the way back to the
 * plugin, so they can be moved but never removed.
 */
const LOCKED_IDS = ['Valenced', 'ValencedPlugins']

export function isLockedSection(section: Section | undefined): boolean {
	if (!section) return false
	if (idsOf(section).some(id => LOCKED_IDS.includes(id))) return true
	return labelOf(section) === 'Valenced'
}

/** The labels of the groups that cannot be removed. */
export function lockedLabels(sections: Section[]): string[] {
	return sections.filter(isLockedSection).map(labelOf).filter(Boolean)
}

/** Drops stored removals that target a protected group. */
export function dropLockedHidden(settings: Settings): Settings | null {
	const locked = (label: string) => label === 'Valenced'
	const hiddenGroups = (settings.hiddenGroups ?? []).filter(
		label => !locked(label),
	)
	const hiddenRows = (settings.hiddenRows ?? []).filter(
		row => !locked(row.group),
	)
	const changed =
		hiddenGroups.length !== (settings.hiddenGroups ?? []).length ||
		hiddenRows.length !== (settings.hiddenRows ?? []).length
	return changed ? { ...settings, hiddenGroups, hiddenRows } : null
}

export const idsOf = (section: Section | undefined): string[] =>
	Array.isArray(section?.settings)
		? (section?.settings as unknown[]).filter(
				(id): id is string => typeof id === 'string',
			)
		: []

/** Turns an internal id into something readable when Discord has no title yet. */
export function humanise(id: string): string {
	const words = id
		.replace(/[_-]+/g, ' ')
		.replace(/([a-z])([A-Z])/g, '$1 $2')
		.trim()
	if (!words) return id
	return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase()
}

/** True when the stored layout has nothing in it yet. */
export const isBlank = (settings: Settings): boolean =>
	settings.groups.length === 0 &&
	Object.keys(settings.rows).length === 0 &&
	settings.hiddenGroups.length === 0 &&
	settings.hiddenRows.length === 0

/**
 * Applies the stored order and the removed items to Discord's sections.
 *
 * Anything he never touched keeps Discord's own position: a group or row that
 * is not named in the layout sorts after the ones that are, in Discord's order.
 */
/** Case, spacing and punctuation ignored, so a label difference cannot hide a match. */
export function norm(value: string): string {
	return String(value ?? '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '')
}

export function applyLayout(
	sections: Section[],
	settings: Settings,
): Section[] {
	const hiddenGroups = new Set(settings.hiddenGroups ?? [])
	const hiddenGroupNorms = new Set([...hiddenGroups].map(norm))
	const hiddenRows = new Set(
		(settings.hiddenRows ?? []).map(row => `${row.group}${SEP}${row.id}`),
	)
	const hiddenRowNorms = new Set((settings.hiddenRows ?? []).map(row => norm(row.id)))

	// A group saved by title may not match any section label. Its title still
	// names a setting, so that setting is hidden wherever it is drawn.
	const hiddenGroupIds = new Set<string>()
	for (const group of hiddenGroups) {
		const id = resolveSettingId(group)
		if (id) hiddenGroupIds.add(id)
	}

	const isHiddenGroup = (section: Section) => {
		const label = labelOf(section)
		if (hiddenGroups.has(label)) return true
		return hiddenGroupNorms.has(norm(label))
	}

	const shown = new Set(
		(settings.shownRows ?? []).map(row => `${row.group}${SEP}${row.id}`),
	)

	const kept = sections

	const withRows = kept.map(section => {
		const label = labelOf(section)
		const ids = idsOf(section)
		const wanted = settings.rows?.[label]

		let next = ids
		if (Array.isArray(wanted) && wanted.length > 0) {
			const rank = new Map<string, number>()
			wanted.forEach((id, index) => rank.set(id, index))
			const fallback = (id: string) =>
				rank.has(id) ? (rank.get(id) as number) : 1e6 + ids.indexOf(id)
			next = [...ids].sort((a, b) => fallback(a) - fallback(b))
		}

		if (isLockedSection(section)) return { ...section, settings: next }

		if (isHiddenGroup(section)) {
			// The group is gone; only the rows he brought back are drawn.
			next = next.filter(id => shown.has(`${label}${SEP}${id}`))
			return { ...section, settings: next }
		}

		next = next.filter(
			id =>
				!hiddenRows.has(`${label}${SEP}${id}`) &&
				!hiddenRowNorms.has(norm(id)) &&
				!hiddenGroupIds.has(id),
		)

		return { ...section, settings: next }
	})

	// Never hand back an empty Settings: if the stored removals would hide every
	// group, the groups are kept and only the rows stay filtered.
	if (withRows.length === 0 && sections.length > 0) {
		return withRowsFrom(sections, settings, hiddenRows)
	}

	// A section whose rows are all hidden must go too, header included.
	const visible = withRows.filter(
		section => isLockedSection(section) || idsOf(section).length > 0,
	)

	const order = settings.groups ?? []
	if (order.length === 0) return visible

	const rank = new Map<string, number>()
	order.forEach((label, index) => rank.set(label, index))
	const fallback = (label: string, index: number) =>
		rank.has(label) ? (rank.get(label) as number) : 1e6 + index

	return visible
		.map((section, index) => ({ section, index }))
		.sort(
			(a, b) =>
				fallback(labelOf(a.section), a.index) -
				fallback(labelOf(b.section), b.index),
		)
		.map(entry => entry.section)
}

/** Row-level filtering only, used when hiding every group is refused. */
function withRowsFrom(
	sections: Section[],
	settings: Settings,
	hiddenRows: Set<string>,
): Section[] {
	return sections.map(section => {
		const label = labelOf(section)
		const ids = idsOf(section)
		const next = isLockedSection(section)
			? ids
			: ids.filter(id => !hiddenRows.has(`${label}${SEP}${id}`))
		return { ...section, settings: next }
	})
}

/** A small, storable copy of the list: group labels and row ids only. */
export function compactSections(sections: Section[]): Section[] {
	return sections.map(section => ({
		label: labelOf(section),
		settings: idsOf(section),
	}))
}

/** Moves one entry of a list, clamping the destination. */
export function move<T>(list: T[], from: number, to: number): T[] {
	if (from === to) return list
	if (from < 0 || from >= list.length) return list
	const next = [...list]
	const clamped = Math.max(0, Math.min(next.length - 1, to))
	const [item] = next.splice(from, 1)
	next.splice(clamped, 0, item)
	return next
}

/** Discord's own order and every row back: the plugin's layout, cleared. */
export function clearedLayout(settings: Settings): Settings {
	return {
		...settings,
		groups: [],
		rows: {},
		hiddenGroups: [],
		hiddenRows: [],
		shownRows: [],
		editMode: false,
	}
}

/** Records the visible order of the groups as his order. */
export function orderOf(sections: Section[]): string[] {
	return sections.map(section => labelOf(section)).filter(Boolean)
}

/** Records the visible order of the rows inside one group. */
export function rowsOf(sections: Section[], label: string): string[] {
	const section = sections.find(item => labelOf(item) === label)
	return section ? idsOf(section) : []
}
