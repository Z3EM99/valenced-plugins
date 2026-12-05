import { Page } from '@valenced/components'
import { Design } from '@valenced/discord/design'
import { React } from '@valenced/react'
import {
	ITEM_TYPES,
	PAGE_SIZE,
	SORT_TYPES,
	clearCache,
	fetchPage,
	openProduct,
	pageLimit,
	productName,
	productPrice,
} from './api'

type Log = (message: string) => void

/**
 * The shop search screen.
 *
 * All of it is our own UI built from Valenced's own exports: no Discord screen is
 * replaced, and a failure anywhere shows a message instead of throwing.
 */
export default function ShopSearchScreen(props: { log?: Log }) {
	const log: Log = props?.log ?? ((message: string) => {})

	const [itemType, setItemType] = React.useState('ALL')
	const [sortType, setSortType] = React.useState('relevance')
	const [color, setColor] = React.useState('')
	const [colors, setColors] = React.useState<string[]>([])
	const [skus, setSkus] = React.useState<string[]>([])
	const [offset, setOffset] = React.useState(0)
	const [loading, setLoading] = React.useState(false)
	const [note, setNote] = React.useState('')

	const load = React.useCallback(
		async (nextOffset: number, append: boolean) => {
			try {
				setLoading(true)
				setNote('')
				const page = await fetchPage(
					{
						itemType,
						color,
						sortType,
						sortDirection: sortType === 'alphabetical' ? 'asc' : 'desc',
					},
					nextOffset,
					log,
				)
				setSkus(previous => (append ? [...previous, ...page.skus] : page.skus))
				setOffset(nextOffset + PAGE_SIZE)
				if (page.colors.length) {
					setColors(previous => [...new Set([...previous, ...page.colors])])
				}
				if (!page.skus.length && !append) setNote('Nothing came back for this filter.')
			} catch (caught) {
				setNote(`Could not load the shop: ${String(caught)}`)
			} finally {
				setLoading(false)
			}
		},
		[itemType, color, sortType, log],
	)

	React.useEffect(() => {
		try {
			clearCache()
			setSkus([])
			setOffset(0)
			load(0, false)
		} catch {
			/* ignore */
		}
	}, [itemType, color, sortType])

	const { TableRowGroup, TableRow } = Design

	const typeRows = ITEM_TYPES.map(type => (
		<TableRow
			key={type.value}
			label={type.label}
			subLabel={itemType === type.value ? 'Selected' : undefined}
			onPress={() => setItemType(type.value)}
		/>
	))

	const sortRows = SORT_TYPES.map(sort => (
		<TableRow
			key={sort.value}
			label={sort.label}
			subLabel={sortType === sort.value ? 'Selected' : undefined}
			onPress={() => setSortType(sort.value)}
		/>
	))

	const colorRows = [
		<TableRow
			key="any"
			label="Any colour"
			subLabel={color === '' ? 'Selected' : undefined}
			onPress={() => setColor('')}
		/>,
		...colors.map(name => (
			<TableRow
				key={name}
				label={name}
				subLabel={color === name ? 'Selected' : undefined}
				onPress={() => setColor(name)}
			/>
		)),
	]

	const resultRows = skus.map(sku => (
		<TableRow
			key={sku}
			label={productName(sku)}
			subLabel={productPrice(sku)}
			onPress={() => openProduct(sku, log)}
		/>
	))

	return (
		<Page>
			<TableRowGroup title="What to show">{typeRows}</TableRowGroup>
			<TableRowGroup title="Sort">{sortRows}</TableRowGroup>
			{colors.length ? <TableRowGroup title="Colour">{colorRows}</TableRowGroup> : null}
			<TableRowGroup title={`Results (${skus.length})`}>
				{note ? <TableRow label={note} subLabel="Change a filter and try again" /> : null}
				{resultRows}
				{loading ? <TableRow label="Loading..." /> : null}
				{!loading && offset / PAGE_SIZE < pageLimit() ? (
					<TableRow
						label="Load more"
						subLabel={`${skus.length} shown so far`}
						onPress={() => load(offset, true)}
					/>
				) : null}
			</TableRowGroup>
		</Page>
	)
}
