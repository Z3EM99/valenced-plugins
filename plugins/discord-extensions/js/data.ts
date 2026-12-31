/**
 * The catalogue itself. It is a JSON file next to this one, so a later refresh
 * is an edit to that file and nothing else.
 */
import raw from './extensions.json'

export interface Entry {
	id: string
	name: string
	publisher: string
	description: string
	category: string
	users: string
	rating: string
	url: string
	checked: string
}

interface Catalogue {
	meta?: { checked?: string; total?: number }
	extensions?: Entry[]
}

const catalogue = raw as Catalogue

/** The date every store page below was opened and checked. */
export const checkedOn: string = catalogue.meta?.checked ?? ''

export const entries: Entry[] = Array.isArray(catalogue.extensions) ? catalogue.extensions : []

/** What a row's address is: the store's canonical page for that extension. */
export function storeUrl(entry: Entry): string {
	if (typeof entry.url === 'string' && entry.url.startsWith('https://chromewebstore.google.com/detail/')) {
		return entry.url
	}
	return `https://chromewebstore.google.com/detail/${entry.id}`
}

/** The entries a search keeps, in catalogue order. */
export function filter(query: string): Entry[] {
	const words = query
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean)
	if (words.length === 0) return entries
	return entries.filter(entry => {
		const haystack = `${entry.name} ${entry.description} ${entry.category} ${entry.publisher}`.toLowerCase()
		return words.every(word => haystack.includes(word))
	})
}
