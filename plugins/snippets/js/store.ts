/*
 * Part of Snippets, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import type { JsonStorage } from '@valenced/json-storage'

export interface Snippet {
	/** The shortcut as saved, exactly as he typed it. */
	code: string
	/** What takes its place. */
	text: string
	/** Off keeps the pair but stops it being offered. Missing means on. */
	on?: boolean
}

export interface Settings {
	enabled: boolean
	/** On: a shortcut expands even inside a longer message. Off: whole message only. */
	expandAnywhere?: boolean
	snippets: Snippet[]
}

export const DEFAULTS: Settings = {
	enabled: true,
	expandAnywhere: true,
	snippets: [],
}

let storage: JsonStorage<Settings> | null = null

export function bind(next: JsonStorage<Settings> | null): void {
	storage = next
}

export function settings(): Settings {
	const cache = storage?.cache as Partial<Settings> | undefined
	const snippets = Array.isArray(cache?.snippets) ? cache?.snippets : []
	return {
		...DEFAULTS,
		...cache,
		snippets: snippets.filter(
			item => item && typeof item.code === 'string' && typeof item.text === 'string',
		),
	}
}

export function useSettings(): Settings {
	storage?.use?.()
	return settings()
}

export function update(patch: Partial<Settings>): void {
	void storage?.set?.({ ...settings(), ...patch }, true)
}

/**
 * One shortcut, however it was typed: case never matters, and the Arabic
 * keyboard's «؛» counts as the Latin «;».
 */
export function normalizeCode(raw: string): string {
	return String(raw ?? '')
		.trim()
		.replace(/؛/g, ';')
		.toLowerCase()
}

/** The snippet for a shortcut, or nothing. A shortcut switched off is not offered. */
export function findSnippet(code: string): Snippet | undefined {
	const wanted = normalizeCode(code)
	if (!wanted) return undefined
	return settings().snippets.find(
		item => item.on !== false && normalizeCode(item.code) === wanted,
	)
}

/** The shortcut is already taken by another snippet (index -1 means a new one). */
export function isTaken(code: string, exceptIndex: number): boolean {
	const wanted = normalizeCode(code)
	if (!wanted) return false
	return settings().snippets.some(
		(item, index) => index !== exceptIndex && normalizeCode(item.code) === wanted,
	)
}

export function saveSnippet(index: number, snippet: Snippet): void {
	const list = [...settings().snippets]
	if (index >= 0 && index < list.length) list[index] = snippet
	else list.push(snippet)
	update({ snippets: list })
}

/** Switches one pair on or off without deleting it. */
export function toggleSnippet(index: number, on: boolean): void {
	const list = [...settings().snippets]
	const item = list[index]
	if (!item) return
	list[index] = { ...item, on }
	update({ snippets: list })
}

export function removeSnippet(index: number): void {
	const list = [...settings().snippets]
	if (index < 0 || index >= list.length) return
	list.splice(index, 1)
	update({ snippets: list })
}
