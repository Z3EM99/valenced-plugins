import { Checkbox, Page, SearchInput } from '@valenced/components'
import { Design } from '@valenced/discord/design'
import { React, ReactNative } from '@valenced/react'
import {
	COLORS,
	Filters,
	ITEM_TYPES,
	PAGE_SIZE,
	SORT_TYPES,
	THEMES,
	clearCache,
	collabFieldAvailable,
	emptyFilters,
	fetchPage,
	isCollab,
	openProduct,
	pageLimit,
	productImage,
	productName,
	productPrice,
	resolveProducts,
} from './api'

type Log = (message: string) => void

const RN: any = (ReactNative as any) ?? {}
const View: any = RN.View ?? null
const Text: any = RN.Text ?? Design.Text
const Pressable: any = RN.Pressable ?? null

const styles: any = {
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
		paddingVertical: 8,
	},
	label: { marginLeft: 10, fontSize: 15 },
	wrap: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		paddingHorizontal: 12,
		paddingVertical: 4,
	},
	swatch: {
		width: 34,
		height: 34,
		borderRadius: 17,
		borderWidth: 2,
		borderColor: 'transparent',
	},
	swatchOn: { borderColor: '#5865F2' },
	swatchWrap: { margin: 4 },
	chip: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 14,
		margin: 4,
		borderWidth: 1,
		borderColor: '#4E5058',
	},
	chipOn: { backgroundColor: '#5865F2', borderColor: '#5865F2' },
	chipText: { fontSize: 13 },
	thumb: { width: 34, height: 34, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)' },
	section: { paddingTop: 8, paddingHorizontal: 16 },
	sectionTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5, opacity: 0.7 },
}

const Image: any = RN.Image ?? null

/** A small preview for a result row, drawn by the client's own image component. */
function Thumb(props: { uri: string }) {
	const [failed, setFailed] = React.useState(false)
	try {
		if (!props.uri || failed || !Image) return null
		return (
			<Image
				source={{ uri: props.uri }}
				style={styles.thumb}
				resizeMode="contain"
				onError={() => setFailed(true)}
			/>
		)
	} catch {
		return null
	}
}

function toggleIn(list: string[], value: string): string[] {
	return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

/**
 * The shop search screen: our own UI, built from Valenced's own exports. No
 * Discord screen is replaced, and a failure shows a message instead of throwing.
 */
export default function ShopSearchScreen(props: { log?: Log }) {
	const log: Log = props?.log ?? ((message: string) => {})

	const [filters, setFilters] = React.useState<Filters>(emptyFilters())
	const [draft, setDraft] = React.useState('')
	const [skus, setSkus] = React.useState<string[]>([])
	const [offset, setOffset] = React.useState(0)
	const [hasMore, setHasMore] = React.useState(false)
	const [loading, setLoading] = React.useState(false)
	const [note, setNote] = React.useState('')
	const [, setTick] = React.useState(0)
	const [revision, setRevision] = React.useState(0)
	const [resetKey, setResetKey] = React.useState(0)

	// Typing waits half a second before it becomes a request.
	React.useEffect(() => {
		const id = setTimeout(() => {
			setFilters(current => (current.search === draft ? current : { ...current, search: draft }))
		}, 500)
		return () => clearTimeout(id)
	}, [draft])

	React.useEffect(() => {
		let cancelled = false
		try {
			clearCache()
			setSkus([])
			setOffset(0)
			setHasMore(false)
			setNote('')
			setLoading(true)
		} catch {
			/* ignore */
		}
		fetchPage(filters, 0, log)
			.then(page => {
				if (cancelled) return
				setSkus(page.skus)
				setOffset(PAGE_SIZE)
				setHasMore(page.hasMore)
				setLoading(false)
				if (!page.skus.length) setNote('Nothing matched these filters.')
				resolveProducts(page.skus, log)
				setTimeout(() => setTick(value => value + 1), 900)
			})
			.catch(caught => {
				if (cancelled) return
				setLoading(false)
				setNote(`Could not load the shop: ${String(caught)}`)
			})
		return () => {
			cancelled = true
		}
	}, [filters, revision, log])

	// Runs the search right away: no debounce, and it refetches even when the
	// term has not changed, so pressing Done always answers.
	const applySearch = React.useCallback(
		(term: string) => {
			try {
				const clean = String(term ?? '')
				setDraft(clean)
				setFilters(current => ({ ...current, search: clean }))
				setRevision(value => value + 1)
			} catch {
				/* ignore */
			}
		},
		[],
	)

	const clearSearch = React.useCallback(() => {
		try {
			setDraft('')
			setResetKey(value => value + 1)
			setFilters(current => ({ ...current, search: '' }))
			setRevision(value => value + 1)
		} catch {
			/* ignore */
		}
	}, [])

	const loadMore = React.useCallback(() => {
		try {
			setLoading(true)
			fetchPage(filters, offset, log)
				.then(page => {
					setSkus(current => [...current, ...page.skus.filter(sku => !current.includes(sku))])
					setOffset(current => current + PAGE_SIZE)
					setHasMore(page.hasMore)
					setLoading(false)
					resolveProducts(page.skus, log)
					setTimeout(() => setTick(value => value + 1), 900)
				})
				.catch(caught => {
					setLoading(false)
					setNote(`Could not load more: ${String(caught)}`)
				})
		} catch (caught) {
			setNote(`Could not load more: ${String(caught)}`)
		}
	}, [filters, offset, log])

	const setFilter = (patch: Partial<Filters>) => {
		try {
			setFilters(current => ({ ...current, ...patch }))
		} catch {
			/* ignore */
		}
	}

	const shown = filters.collabs ? skus.filter(sku => isCollab(sku)) : skus
	const collabKnown = filters.collabs ? collabFieldAvailable(skus) : true

	const typeRows = View
		? ITEM_TYPES.map(type => (
				<View key={type.value} style={styles.row}>
					<Checkbox
						checked={filters.itemTypes.includes(type.value)}
						onToggle={() => setFilter({ itemTypes: toggleIn(filters.itemTypes, type.value) })}
					/>
					<Text style={styles.label}>{type.label}</Text>
				</View>
			))
		: null

	const swatches = View
		? COLORS.map(color => (
				<Pressable
					key={color.value}
					style={styles.swatchWrap}
					onPress={() => setFilter({ colors: toggleIn(filters.colors, color.value) })}
					accessibilityLabel={color.label}
				>
					<View
						style={[styles.swatch, { backgroundColor: color.swatch }, filters.colors.includes(color.value) ? styles.swatchOn : null]}
					/>
				</Pressable>
			))
		: null

	const themeChips = View
		? THEMES.map(theme => {
				const on = filters.themes.includes(theme.value)
				return (
					<Pressable
						key={theme.value}
						style={[styles.chip, on ? styles.chipOn : null]}
						onPress={() => setFilter({ themes: toggleIn(filters.themes, theme.value) })}
					>
						<Text style={styles.chipText}>{theme.label}</Text>
					</Pressable>
				)
			})
		: null

	const { TableRowGroup, TableRow } = Design

	const sortRows = SORT_TYPES.map(sort => (
		<TableRow
			key={sort.value}
			label={sort.label}
			subLabel={filters.sortType === sort.value ? 'Selected' : undefined}
			onPress={() => setFilter({ sortType: sort.value })}
		/>
	))

	const resultRows = shown.map(sku => {
		const uri = productImage(sku)
		return (
			<TableRow
				key={sku}
				label={productName(sku)}
				subLabel={productPrice(sku)}
				icon={uri ? <Thumb uri={uri} /> : undefined}
				onPress={() => openProduct(sku, log)}
			/>
		)
	})

	return (
		<Page>
			<SearchInput
				key={`search-${resetKey}`}
				value={draft}
				onChange={setDraft}
				onSubmitEditing={() => applySearch(draft)}
				returnKeyType="search"
				placeholder="Search the shop"
			/>

			<TableRowGroup title="Search">
				<TableRow
					label="Search now"
					subLabel={draft ? `"${draft}"` : 'Type a word first'}
					onPress={() => applySearch(draft)}
				/>
				{filters.search ? (
					<TableRow
						label="Clear search"
						subLabel="Back to the whole shop"
						onPress={clearSearch}
					/>
				) : null}
			</TableRowGroup>

			{View ? (
				<View style={styles.section}>
					<Text style={styles.sectionTitle}>ITEM TYPE</Text>
				</View>
			) : null}
			{typeRows}

			<TableRowGroup title="Show only">
				<TableRow
					label="Orbs eligible"
					subLabel={filters.orbsEligible ? 'On' : undefined}
					onPress={() => setFilter({ orbsEligible: !filters.orbsEligible })}
				/>
				<TableRow
					label="Collabs"
					subLabel={filters.collabs ? 'On' : undefined}
					onPress={() => setFilter({ collabs: !filters.collabs })}
				/>
			</TableRowGroup>

			{View ? (
				<View style={styles.section}>
					<Text style={styles.sectionTitle}>COLOUR</Text>
				</View>
			) : null}
			{View ? <View style={styles.wrap}>{swatches}</View> : null}

			{View ? (
				<View style={styles.section}>
					<Text style={styles.sectionTitle}>THEME</Text>
				</View>
			) : null}
			{View ? <View style={styles.wrap}>{themeChips}</View> : null}

			<TableRowGroup title="Sort">{sortRows}</TableRowGroup>

			<TableRowGroup
				title={
					filters.search
						? `Results for "${filters.search}" (${shown.length})`
						: `Results (${shown.length})`
				}
			>
				{note ? <TableRow label={note} /> : null}
				{filters.collabs && !collabKnown ? (
					<TableRow label="The shop data has no collaboration field, so this filter changes nothing." />
				) : null}
				{resultRows}
				{loading ? <TableRow label="Loading..." /> : null}
				{!loading && hasMore && offset / PAGE_SIZE < pageLimit() ? (
					<TableRow
						label="Load more"
						subLabel={`${shown.length} shown so far`}
						onPress={loadMore}
					/>
				) : null}
				<TableRow
					label="Clear filters"
					onPress={() => {
						try {
							setDraft('')
							setResetKey(value => value + 1)
							setFilters(emptyFilters())
						} catch {
							/* ignore */
						}
					}}
				/>
			</TableRowGroup>
		</Page>
	)
}
