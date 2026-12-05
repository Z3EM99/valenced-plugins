import { Stores } from '@valenced/discord/flux'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'

type Log = (message: string) => void

/** How many products one page asks for. */
export const PAGE_SIZE = 24

/** How long a page of results is reused before asking again. */
const CACHE_MS = 10 * 60_000

/** Never ask for more than this many pages in one go. */
const MAX_PAGES = 10

export interface Filters {
	itemType: string
	color: string
	sortType: string
	sortDirection: string
}

export const ITEM_TYPES = [
	{ value: 'ALL', label: 'All' },
	{ value: 'AVATAR_DECORATION', label: 'Avatar Decorations' },
	{ value: 'PROFILE_EFFECT', label: 'Profile Effects' },
	{ value: 'NAMEPLATE', label: 'Nameplates' },
	{ value: 'PROFILE_FRAME', label: 'Profile Frames' },
	{ value: 'BUNDLE', label: 'Bundles' },
]

export const SORT_TYPES = [
	{ value: 'relevance', label: 'For You' },
	{ value: 'recency', label: 'Newest' },
	{ value: 'price', label: 'Price' },
	{ value: 'popularity', label: 'Popular' },
	{ value: 'alphabetical', label: 'A to Z' },
]

function isUrl(value: any): boolean {
	return typeof value === 'string' && value.length > 1
}

/**
 * Discord's own collectibles search endpoint, read from the client rather than
 * written down here, so it keeps working when Discord moves it.
 */
export function searchUrl(): string {
	try {
		const direct: any = lookupModule(withProps('COLLECTIBLES_SEARCH'))
		if (isUrl(direct?.COLLECTIBLES_SEARCH)) return String(direct.COLLECTIBLES_SEARCH)
	} catch {
		/* try the next shape */
	}

	try {
		const mod: any = lookupModule(withProps('Endpoints'))
		const endpoints = mod?.Endpoints ?? mod?.default?.Endpoints
		if (isUrl(endpoints?.COLLECTIBLES_SEARCH)) return String(endpoints.COLLECTIBLES_SEARCH)
	} catch {
		/* try the next shape */
	}

	try {
		const modules: any[] = getModules(withProps('Endpoints')) as any[]
		for (const mod of modules ?? []) {
			const endpoints = mod?.Endpoints ?? mod?.default?.Endpoints
			if (isUrl(endpoints?.COLLECTIBLES_SEARCH)) return String(endpoints.COLLECTIBLES_SEARCH)
		}
	} catch {
		/* nothing found */
	}

	return ''
}

/** The client's own HTTP helper, which already carries the login. */
function http(): any {
	try {
		const mod: any = lookupModule(withProps('HTTP'))
		const helper = mod?.HTTP ?? mod?.default?.HTTP
		if (helper && typeof helper.get === 'function') return helper
	} catch {
		/* try the next shape */
	}
	try {
		const modules: any[] = getModules(withProps('HTTP')) as any[]
		for (const mod of modules ?? []) {
			const helper = mod?.HTTP ?? mod?.default?.HTTP
			if (helper && typeof helper.get === 'function') return helper
		}
	} catch {
		/* nothing found */
	}
	return null
}

const cache = new Map<string, { at: number; skus: string[]; colors: string[] }>()

function cacheKey(filters: Filters, offset: number): string {
	return `${filters.itemType}|${filters.color}|${filters.sortType}|${filters.sortDirection}|${offset}`
}

function skusFrom(body: any): string[] {
	try {
		if (Array.isArray(body?.skus)) return body.skus.map((id: any) => String(id))
		if (Array.isArray(body?.products)) {
			return body.products
				.map((product: any) => String(product?.sku_id ?? product?.skuId ?? product?.id ?? ''))
				.filter((id: string) => id.length > 0)
		}
	} catch {
		/* treat as empty */
	}
	return []
}

function colorsFrom(body: any): string[] {
	try {
		const raw = body?.colors ?? body?.available_colors ?? body?.filters?.colors
		if (Array.isArray(raw)) return raw.map((value: any) => String(value)).filter(Boolean)
	} catch {
		/* ignore */
	}
	return []
}

export interface Page {
	skus: string[]
	colors: string[]
}

/** One page of results, asked of Discord and then remembered for a while. */
export async function fetchPage(filters: Filters, offset: number, log: Log): Promise<Page> {
	const key = cacheKey(filters, offset)
	const hit = cache.get(key)
	if (hit && Date.now() - hit.at < CACHE_MS) return { skus: hit.skus, colors: hit.colors }

	const url = searchUrl()
	if (!url) {
		log('the collectibles search endpoint was not found')
		return { skus: [], colors: [] }
	}

	const helper = http()
	if (!helper) {
		log('the client HTTP helper was not found')
		return { skus: [], colors: [] }
	}

	const query: Record<string, any> = {
		item_types: filters.itemType && filters.itemType !== 'ALL' ? [filters.itemType] : [],
		colors: filters.color ? [filters.color] : [],
		offset: Math.max(0, offset),
		limit: PAGE_SIZE,
		sort_type: filters.sortType || 'relevance',
		sort_direction: filters.sortDirection || 'desc',
	}

	try {
		const response: any = await helper.get({ url, query, timeout: 15_000, rejectWithError: true })
		const body = response?.body ?? response
		const skus = skusFrom(body)
		const colors = colorsFrom(body)
		cache.set(key, { at: Date.now(), skus, colors })
		log(`search ${url} returned ${skus.length} product(s) at offset ${offset}`)
		return { skus, colors }
	} catch (error) {
		log(`search failed: ${String((error as any)?.message ?? error)}`)
		return { skus: [], colors: [] }
	}
}

/** Drops cached pages, so a new filter starts clean. */
export function clearCache() {
	try {
		cache.clear()
	} catch {
		/* ignore */
	}
}

/** How many pages may be loaded for the current filters. */
export function pageLimit(): number {
	return MAX_PAGES
}

/** A product, read from the store the shop itself fills. Read only, never patched. */
export function productOf(skuId: string): any {
	try {
		const store: any = (Stores as any).StorefrontProductStore
		const product =
			store?.getProduct?.(skuId) ?? store?.getProductRecord?.(skuId) ?? store?.getSKU?.(skuId)
		return product ?? null
	} catch {
		return null
	}
}

/** The name to show for a product, falling back to its id. */
export function productName(skuId: string): string {
	try {
		const product = productOf(skuId)
		const name = product?.name ?? product?.summary ?? product?.skuName
		if (typeof name === 'string' && name.length) return name
	} catch {
		/* fall through */
	}
	return skuId
}

/** The price to show, when the product carries one in a shape we can read. */
export function productPrice(skuId: string): string {
	try {
		const product = productOf(skuId)
		const prices = product?.prices
		if (!prices || typeof prices !== 'object') return ''
		const entries = Object.values(prices as Record<string, any>)
		for (const entry of entries) {
			const amount =
				typeof entry === 'number'
					? entry
					: (entry?.amount ?? entry?.unit_amount ?? entry?.unitAmount ?? null)
			if (typeof amount === 'number' && amount > 0) {
				return `$${(amount / 100).toFixed(2)}`
			}
		}
	} catch {
		/* fall through */
	}
	return ''
}

/** Opens Discord's own product page for a result. */
export function openProduct(skuId: string, log: Log) {
	try {
		const mod: any = lookupModule(withProps('openProductDetailsActionSheet'))
		const open =
			mod?.openProductDetailsActionSheet ?? mod?.default?.openProductDetailsActionSheet ?? null
		if (typeof open !== 'function') {
			log('the product page action was not found')
			return
		}
		open({ skuId })
	} catch (error) {
		log(`could not open the product: ${String(error)}`)
	}
}
