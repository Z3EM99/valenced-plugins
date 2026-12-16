/*
 * Part of Snippets, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import type { JsonStorage } from '@valenced/json-storage'

export interface Snippet {
	/** The shortcut as saved, always starting with the Latin semicolon. */
	code: string
	/** What takes its place. */
	text: string
}

export interface Settings {
	enabled: boolean
	snippets: Snippet[]
}

export const DEFAULTS: Settings = {
	enabled: true,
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
 * One shortcut, however it was typed: the Arabic keyboard gives «؛» from the
 * semicolon key, so both marks count, and case never matters.
 */
export function normalizeCode(raw: string): string {
	const trimmed = String(raw ?? '')
		.trim()
		.replace(/؛/g, ';')
		.replace(/\s+/g, '')
	const body = trimmed.replace(/^;+/, '')
	return body ? `;${body}`.toLowerCase() : ''
}

/** The snippet for a shortcut, or nothing. */
export function findSnippet(code: string): Snippet | undefined {
	const wanted = normalizeCode(code)
	if (!wanted) return undefined
	return settings().snippets.find(item => normalizeCode(item.code) === wanted)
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

export function removeSnippet(index: number): void {
	const list = [...settings().snippets]
	if (index < 0 || index >= list.length) return
	list.splice(index, 1)
	update({ snippets: list })
}
