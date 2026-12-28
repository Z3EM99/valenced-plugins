/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Discord's own shop, read through Discord's own modules: the catalogue is
 * fetched with the same call the shop screen makes, and every product's
 * picture comes from the helper that builds those pictures. Nothing here
 * guesses a URL.
 *
 * The shape of the catalogue differs between builds, so what comes back is
 * walked loosely and whatever looks like a product is kept. The first product
 * is written to the log, so a build that answers differently can be fixed from
 * one log instead of a guess.
 */
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { log, noteError } from './log'

type Any = Record<string, any>

export interface ShopItem {
	category: string
	name: string
	skuId: string
	asset?: string
	type?: string
	imageUrl?: string
}

export interface ShopResult {
	items: ShopItem[]
	error?: string
}

let catalogue: Any | undefined
let assetHelper: Any | undefined

function findModules(): void {
	if (!catalogue) {
		try {
			catalogue = lookupModule(withProps('fetchCollectiblesCategories'))[0] as Any | undefined
			if (catalogue) log('shop: catalogue module found')
			else log('shop: no module exports fetchCollectiblesCategories')
		} catch (error) {
			noteError('shop: find catalogue', error)
		}
	}
	if (!assetHelper) {
		try {
			assetHelper = lookupModule(withProps('getCollectiblesItemAssetUrl'))[0] as Any | undefined
			if (assetHelper) log('shop: asset helper found')
			else log('shop: no module exports getCollectiblesItemAssetUrl')
		} catch (error) {
			noteError('shop: find asset helper', error)
		}
	}
}

/** The picture for one product, from Discord's own helper. */
function pictureOf(item: Any): string | undefined {
	try {
		const build = assetHelper?.getCollectiblesItemAssetUrl
		if (typeof build !== 'function') return undefined
		// The item that carries the asset comes first: the product around it has
		// nothing the picture builder can use.
		for (const candidate of [item?.items?.[0], item, item?.items?.[0]?.asset]) {
			if (!candidate) continue
			try {
				const url = build(candidate)
				if (typeof url === 'string' && url.startsWith('https://') && !url.includes('undefined') && !url.includes('null')) {
					return url
				}
			} catch {
				// Try the next shape.
			}
		}
	} catch {
		// No picture is not a failure.
	}
	return undefined
}

const text = (value: unknown): string | undefined =>
	typeof value === 'string' && value.trim() ? value.trim() : undefined

/** Whatever a category holds that looks like products. */
function productsOf(category: Any): Any[] {
	for (const key of ['products', 'skus', 'items', 'variants']) {
		const list = category?.[key]
		if (Array.isArray(list)) return list
	}
	return []
}

function normalise(raw: Any): ShopItem[] {
	const root = raw?.body ?? raw
	const categories = Array.isArray(root?.categories)
		? root.categories
		: Array.isArray(root)
			? root
			: []
	const items: ShopItem[] = []
	for (const category of categories) {
		const categoryName = text(category?.name) ?? text(category?.summary) ?? 'Shop'
		for (const product of productsOf(category)) {
			const skuId =
				text(product?.sku_id) ?? text(product?.skuId) ?? text(product?.id) ?? ''
			const name = text(product?.name) ?? text(product?.summary) ?? text(product?.label)
			if (!skuId || !name) continue
			const first = Array.isArray(product?.items) ? product.items[0] : undefined
			items.push({
				category: categoryName,
				name,
				skuId,
				asset: text(first?.asset) ?? text(product?.asset),
				type: text(first?.type) ?? text(product?.type),
				imageUrl: pictureOf(product),
			})
			if (items.length >= 600) return items
		}
	}
	return items
}

/** Fetches the catalogue once and hands back what it could read. */
export async function loadShop(): Promise<ShopResult> {
	findModules()
	const fetch = catalogue?.fetchCollectiblesCategories
	if (typeof fetch !== 'function') {
		return { items: [], error: 'this build does not let a plugin read the shop' }
	}
	try {
		let raw: Any
		try {
			raw = await fetch()
		} catch {
			// Some builds want the options the shop screen passes.
			raw = await fetch({ variantsReturnStyle: 1, includeBundles: true })
		}
		const items = normalise(raw)
		log(`shop: ${items.length} products read`)
		const first = items[0]
		if (first) {
			log(`shop: first product ${first.category} / ${first.name} / ${first.skuId}`)
			log(`shop: first picture ${first.imageUrl ?? 'none'}`)
		} else {
			const sample = JSON.stringify(raw ?? null).slice(0, 240)
			log(`shop: nothing recognised in ${sample}`)
		}
		return items.length
			? { items }
			: { items: [], error: 'the shop answered in a shape this build of the plugin does not read yet' }
	} catch (error) {
		noteError('shop: fetch', error)
		const message = error instanceof Error ? error.message : String(error)
		return { items: [], error: `the shop did not answer: ${message}` }
	}
}
