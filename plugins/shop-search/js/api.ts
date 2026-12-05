import { Stores } from '@valenced/discord/flux'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'

type Log = (message: string) => void

/** How many products one page asks for. Discord's endpoint allows up to 100. */
export const PAGE_SIZE = 24

/** How long a page of results is reused before asking again. */
const CACHE_MS = 10 * 60_000

/** Never ask for more than this many pages for one set of filters. */
const MAX_PAGES = 10

/** The most products we resolve details for at once. */
const MAX_RESOLVE = PAGE_SIZE

export interface Filters {
	itemTypes: string[]
	colors: string[]
	themes: string[]
	orbsEligible: boolean
	collabs: boolean
	search: string
	sortType: string
	sortDirection: string
}

/**
 * Values below are Discord's own collectibles enums, as used by
 * CollectibleSearchItemType / CollectibleSearchSortType in the client and by
 * the /collectibles-products/search query.
 */
export const ITEM_TYPES = [
	{ value: 'AVATAR_DECORATION', label: 'Avatar Decorations' },
	{ value: 'NAMEPLATE', label: 'Nameplates' },
	{ value: 'PROFILE_EFFECT', label: 'Profile Effects' },
	{ value: 'PROFILE_FRAME', label: 'Profile Frames' },
	{ value: 'BUNDLE', label: 'Bundles' },
]

export const THEMES = [
	{ value: 'COLLECTIBLES_THEME_ANIME', label: 'Anime' },
	{ value: 'COLLECTIBLES_THEME_GAMING', label: 'Gaming' },
	{ value: 'COLLECTIBLES_THEME_CUTE_COZY', label: 'Cute & Cozy' },
	{ value: 'COLLECTIBLES_THEME_SCI_FI', label: 'Sci-Fi' },
	{ value: 'COLLECTIBLES_THEME_FOOD_DRINKS', label: 'Food & Drinks' },
	{ value: 'COLLECTIBLES_THEME_FANTASY', label: 'Fantasy' },
	{ value: 'COLLECTIBLES_THEME_ANIMALS_PETS', label: 'Animals & Pets' },
	{ value: 'COLLECTIBLES_THEME_NATURE', label: 'Nature' },
	{ value: 'COLLECTIBLES_THEME_MOVIES_TV_SHOWS', label: 'Movies & TV' },
	{ value: 'COLLECTIBLES_THEME_DARK_MOODY', label: 'Dark & Moody' },
]

export const COLORS = [
	{ value: 'COLLECTIBLES_COLOR_BLUE', label: 'Blue', swatch: '#3B82F6' },
	{ value: 'COLLECTIBLES_COLOR_GREEN', label: 'Green', swatch: '#23A55A' },
	{ value: 'COLLECTIBLES_COLOR_PINK', label: 'Pink', swatch: '#EB459E' },
	{ value: 'COLLECTIBLES_COLOR_RED', label: 'Red', swatch: '#DA373C' },
	{ value: 'COLLECTIBLES_COLOR_YELLOW', label: 'Yellow', swatch: '#F0B232' },
	{ value: 'COLLECTIBLES_COLOR_ORANGE', label: 'Orange', swatch: '#E67E22' },
	{ value: 'COLLECTIBLES_COLOR_PURPLE', label: 'Purple', swatch: '#9B59B6' },
	{ value: 'COLLECTIBLES_COLOR_BROWN', label: 'Brown', swatch: '#8D6E63' },
	{ value: 'COLLECTIBLES_COLOR_BLACK', label: 'Black', swatch: '#111214' },
	{ value: 'COLLECTIBLES_COLOR_WHITE', label: 'White', swatch: '#FFFFFF' },
]

/** The client's own sort types, relevance first. */
export const SORT_TYPES = [
	{ value: 'relevance', label: 'Relevance' },
	{ value: 'recency', label: 'Newest' },
	{ value: 'price', label: 'Price' },
	{ value: 'popularity', label: 'Popular' },
]

export function emptyFilters(): Filters {
	return {
		itemTypes: [],
		colors: [],
		themes: [],
		orbsEligible: false,
		collabs: false,
		search: '',
		sortType: 'relevance',
		sortDirection: 'desc',
	}
}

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

/** The query this plugin sends. Nothing here is invented: each field is one the
 *  endpoint documents. */
export function buildQuery(filters: Filters, offset: number): Record<string, any> {
	const query: Record<string, any> = {
		offset: Math.max(0, offset),
		limit: PAGE_SIZE,
		sort_type: filters.sortType || 'relevance',
		sort_direction: filters.sortDirection || 'desc',
	}
	if (filters.itemTypes.length) query.item_types = filters.itemTypes.slice()
	if (filters.colors.length) query.colors = filters.colors.slice()
	if (filters.themes.length) query.themes = filters.themes.slice()
	if (filters.orbsEligible) query.orbs_eligible = true
	const term = String(filters.search ?? '')
		.trim()
		.slice(0, 256)
	if (term) query.search = term
	return query
}

const cache = new Map<string, { at: number; skus: string[]; hasMore: boolean; total: number }>()

function cacheKey(filters: Filters, offset: number): string {
	return `${JSON.stringify(buildQuery(filters, 0))}#${offset}`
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

export interface Page {
	skus: string[]
	hasMore: boolean
	total: number
}

const EMPTY_PAGE: Page = { skus: [], hasMore: false, total: 0 }

/** One page of results, asked of Discord and then remembered for a while. */
export async function fetchPage(filters: Filters, offset: number, log: Log): Promise<Page> {
	const key = cacheKey(filters, offset)
	const hit = cache.get(key)
	if (hit && Date.now() - hit.at < CACHE_MS) {
		return { skus: hit.skus, hasMore: hit.hasMore, total: hit.total }
	}

	const url = searchUrl()
	if (!url) {
		log('the collectibles search endpoint was not found')
		return EMPTY_PAGE
	}

	const helper = http()
	if (!helper) {
		log('the client HTTP helper was not found')
		return EMPTY_PAGE
	}

	const query = buildQuery(filters, offset)

	try {
		const response: any = await helper.get({ url, query, timeout: 15_000, rejectWithError: true })
		const body = response?.body ?? response
		const skus = skusFrom(body)
		const hasMore = body?.pagination?.has_more === true
		const total = Number(body?.pagination?.total ?? 0) || 0
		cache.set(key, { at: Date.now(), skus, hasMore, total })
		log(`search returned ${skus.length} product(s) at offset ${offset}`)
		return { skus, hasMore, total }
	} catch (error) {
		log(`search failed: ${String((error as any)?.message ?? error)}`)
		return EMPTY_PAGE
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

/**
 * Asks the client itself to load products it does not have yet, the same call the
 * shop makes for its own cards. Nothing is patched; this only fills a cache.
 */
export function resolveProducts(skus: string[], log: Log) {
	try {
		const mod: any = lookupModule(withProps('fetchCollectiblesProduct'))
		const fetchOne =
			mod?.fetchCollectiblesProduct ??
			mod?.default?.fetchCollectiblesProduct ??
			mod?.default?.default?.fetchCollectiblesProduct ??
			null
		if (typeof fetchOne !== 'function') {
			log('the client product fetch was not found, so some names may be missing')
			return
		}
		let asked = 0
		for (const sku of skus) {
			if (asked >= MAX_RESOLVE) break
			if (productOf(sku)) continue
			asked += 1
			try {
				const pending = fetchOne(sku, { includeBundles: true })
				if (pending && typeof pending.catch === 'function') pending.catch(() => {})
			} catch {
				/* the client backs off on its own */
			}
		}
	} catch (error) {
		log(`could not load product details: ${String(error)}`)
	}
}

/** The name to show for a product, falling back to its id. */
export function productName(skuId: string): string {
	try {
		const product = productOf(skuId)
		const name = product?.name ?? product?.summary ?? product?.skuName ?? product?.baseVariantName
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

/**
 * The image URL the product record already carries, the same one the shop uses
 * for its own cards. Read only: nothing is fetched or decoded here.
 */
export function productImage(skuId: string): string {
	try {
		const product = productOf(skuId)
		if (!product) return ''
		const assets = product.previewAssets ?? product.preview_assets ?? null
		const candidates = [
			assets?.fgStatic,
			assets?.fg_static,
			assets?.fgAnimated,
			assets?.fg_animated,
			assets?.bgStatic,
			assets?.bg_static,
			assets?.bgAnimated,
			assets?.bg_animated,
			product.imageUrl,
			product.image_url,
			product.thumbnail,
		]
		for (const value of candidates) {
			if (typeof value === 'string' && value.length > 8) return value
		}
	} catch {
		/* fall through */
	}
	return ''
}

/** Whether the loaded products carry any collaboration marker we can read. */
export function collabFieldAvailable(skus: string[]): boolean {
	try {
		for (const sku of skus) {
			const product = productOf(sku)
			if (!product) continue
			if (
				product.collab != null ||
				product.collabName != null ||
				product.collab_name != null ||
				product.series != null ||
				product.partner != null
			) {
				return true
			}
		}
	} catch {
		/* ignore */
	}
	return false
}

/** Whether one product is part of a collaboration, when the data says so. */
export function isCollab(skuId: string): boolean {
	try {
		const product = productOf(skuId)
		if (!product) return false
		return Boolean(
			product.collab ?? product.collabName ?? product.collab_name ?? product.series ?? product.partner,
		)
	} catch {
		return false
	}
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
