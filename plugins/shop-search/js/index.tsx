import { Design } from '@valenced/discord/design'
import {
	onSettingsModulesLoaded,
	registerSettingsItem,
	registerSettingsSection,
} from '@valenced/discord/modules/settings'
import { lookupModule } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { afterJSX } from '@valenced/react/jsx-runtime'
import ShopSearchScreen from './screen'

type Cleanup = (fn: () => void) => void
type Log = (message: string) => void

/** Pushes our own screen on top of whatever is open, using the client's modal stack. */
function openScreen(log: Log) {
	try {
		const mod: any = lookupModule(withProps('pushLazy'))
		const push = mod?.pushLazy ?? mod?.default?.pushLazy ?? null
		if (typeof push !== 'function') {
			log('the modal stack was not found, so the screen cannot open here')
			return
		}
		push(Promise.resolve({ default: () => <ShopSearchScreen log={log} /> }), {})
	} catch (error) {
		log(`could not open the shop search screen: ${String(error)}`)
	}
}

export default plugin({
	start({ cleanup, logger }) {
		const log = (message: string) => {
			try {
				logger.log(message)
			} catch {
				/* ignore */
			}
		}

		// A settings entry, registered through the supported API, so the screen is
		// reachable even if the shop hook below ever stops matching.
		try {
			cleanup(
				onSettingsModulesLoaded(() => {
					try {
						cleanup(
							registerSettingsSection('Z3EM_SHOP_SEARCH', {
								label: 'Shop Search',
								settings: ['Z3EM_SHOP_SEARCH_OPEN'],
							}),
							registerSettingsItem('Z3EM_SHOP_SEARCH_OPEN', {
								type: 'route',
								title: () => 'Shop Search',
								screen: {
									route: 'Z3EMShopSearchScreen',
									getComponent: () => ShopSearchScreen,
								},
							}),
						)
					} catch (error) {
						log(`could not register the settings entry: ${String(error)}`)
					}
				}),
			)
		} catch (error) {
			log(`could not watch the settings modules: ${String(error)}`)
		}

		// One hook on the shop screen: it hands the original element back untouched
		// and only adds our button next to it.
		try {
			const mod: any = lookupModule(withName('CollectiblesShopScreen'))
			const sheet = mod?.default ?? null
			if (!sheet) {
				log('CollectiblesShopScreen was not found, so the shop button is skipped')
			} else {
				cleanup(
					afterJSX(sheet, (element: any) => {
						try {
							return (
								<>
									{element}
									<ShopEntryButton onPress={() => openScreen(log)} />
								</>
							)
						} catch {
							return element
						}
					}),
				)
				log('CollectiblesShopScreen: added the shop search button')
			}
		} catch (error) {
			log(`could not add the shop button: ${String(error)}`)
		}

		log('Shop Search started')
	},

	SettingsComponent() {
		const { TableRowGroup, TableRow } = Design
		const log = () => {}

		return (
			<TableRowGroup title="Shop Search">
				<TableRow
					label="Open shop search"
					subLabel="Browse decorations, effects, nameplates and frames with filters"
					onPress={() => {
						try {
							openScreen(log)
						} catch {
							/* ignore */
						}
					}}
				/>
			</TableRowGroup>
		)
	},
})

/** A small button drawn next to the shop, built only from Valenced's own exports. */
function ShopEntryButton({ onPress }: { onPress: () => void }) {
	try {
		const { TableRowGroup, TableRow } = Design
		return (
			<TableRowGroup title="Shop Search">
				<TableRow
					label="Search the shop"
					subLabel="Filter by type, colour and sort order"
					onPress={() => {
						try {
							onPress()
						} catch {
							/* ignore */
						}
					}}
				/>
			</TableRowGroup>
		)
	} catch {
		return null
	}
}
