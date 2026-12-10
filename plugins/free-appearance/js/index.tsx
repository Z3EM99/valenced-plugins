import { Stores, Dispatcher, onFluxEventDispatched } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { before, instead } from '@valenced/patcher'
import SettingsComponent from './settings'
import { status, type Settings } from './state'
import type { JsonStorage } from '@valenced/json-storage'

interface ProductCatalog {
	canUserUse(perk: unknown, user?: unknown): boolean
}

interface PerkModule {
	Perk: Record<string, number>
}

interface MobileThemesUtils {
	isNitroGatedMobileTheme(theme: unknown): boolean
}

interface ThemeActions {
	updateBackgroundGradientPreset(preset: number): void
	updateMobilePendingThemeIndex(index: number): void
}

/** Appearance lists the plain themes first; the colour themes come after them. */
const FIRST_COLOUR_THEME = 4

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: { enabled: true, preset: false },
	},

	start({ cleanup, jsonStorage, plugin }) {
		const storage = jsonStorage as JsonStorage<Settings>
		const on = () => storage.cache?.enabled ?? true

		// The colour themes are checked against one perk. Its number lives in the
		// Perk enum, so read it from there instead of hardcoding a value that can
		// move between Discord builds.
		let themePerk: number | undefined
		let perkLookups = 0

		const findThemePerk = () => {
			if (themePerk !== undefined) return themePerk
			if (perkLookups++ > 5) return themePerk

			try {
				getModules(withProps<PerkModule>('Perk'), module => {
					const value = module?.Perk?.CLIENT_THEMES
					if (typeof value === 'number') themePerk = value
				})
			} catch (error) {
				status.note = `Perk lookup: ${String(error)}`
			}

			return themePerk
		}

		findThemePerk()

		// 1. The Nitro check itself. Everything that asks "can this user use
		// colour themes" ends up here, including the store that decides whether
		// a picked theme is applied or only previewed.
		cleanup(
			getModules(withProps<ProductCatalog>('canUserUse'), catalog => {
				if (typeof catalog?.canUserUse !== 'function') {
					status.catalog = 'missing'
					return
				}

				try {
					cleanup(
						instead(catalog, 'canUserUse', function (args, original) {
							if (on()) {
								const perk = findThemePerk()
								if (perk === undefined) status.catalog = 'waiting'
								else if (args[0] === perk) return true
							}

							return original.apply(this, args)
						}),
					)
					status.catalog = themePerk === undefined ? 'waiting' : 'ready'
				} catch (error) {
					status.catalog = 'error'
					status.note = `canUserUse: ${String(error)}`
				}
			}),
		)

		// 2. The lock drawn over a theme in the picker.
		cleanup(
			getModules(withProps<MobileThemesUtils>('isNitroGatedMobileTheme'), utils => {
				if (typeof utils?.isNitroGatedMobileTheme !== 'function') {
					status.themePicker = 'missing'
					return
				}

				try {
					cleanup(
						instead(utils, 'isNitroGatedMobileTheme', function (args, original) {
							if (on()) return false
							return original.apply(this, args)
						}),
					)
					status.themePicker = 'ready'
				} catch (error) {
					status.themePicker = 'error'
					status.note = `theme picker: ${String(error)}`
				}
			}),
		)

		// 3. Remember what was picked, so the theme can be put back on start.
		cleanup(
			getModules(withProps<ThemeActions>('updateBackgroundGradientPreset'), actions => {
				if (typeof actions?.updateBackgroundGradientPreset !== 'function') {
					status.themeActions = 'missing'
					return
				}

				try {
					cleanup(
						before(actions, 'updateBackgroundGradientPreset', args => {
							if (typeof args[0] === 'number') {
								status.lastPreset = args[0]
								storage.set({ preset: args[0] })
							}
							return args
						}),
					)

					if (typeof actions.updateMobilePendingThemeIndex === 'function') {
						cleanup(
							before(actions, 'updateMobilePendingThemeIndex', args => {
								// A plain theme (Light, Dark, Midnight, Auto) replaces the colour one.
								if (typeof args[0] === 'number' && args[0] < FIRST_COLOUR_THEME) {
									status.lastPreset = false
									storage.set({ preset: false })
								}
								return args
							}),
						)
					}

					status.themeActions = 'ready'
				} catch (error) {
					status.themeActions = 'error'
					status.note = `theme actions: ${String(error)}`
				}
			}),
		)

		// 4. Keep the theme on this phone. Discord would send it to the account,
		// where the same Nitro check runs again, so the sync goes out without it
		// and the theme is applied locally.
		try {
			cleanup(
				onFluxEventDispatched('SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE', payload => {
					if (!on()) return payload

					const appearance = (payload as any)?.changes?.appearance
					if (!appearance || appearance.shouldSync === false) return payload

					const picked = appearance.settings?.clientThemeSettings?.backgroundGradientPresetId
					if (typeof picked !== 'number') return payload

					appearance.shouldSync = false
					appearance.settings.clientThemeSettings = {
						...appearance.settings.clientThemeSettings,
						backgroundGradientPresetId: undefined,
					}

					setTimeout(() => {
						try {
							Dispatcher.dispatch({
								type: 'UPDATE_BACKGROUND_GRADIENT_PRESET',
								presetId: picked,
							})
						} catch (error) {
							plugin.reportError(`re-apply theme: ${String(error)}`)
						}
					}, 0)

					return payload
				}),
			)
			status.syncGuard = 'ready'
		} catch (error) {
			status.syncGuard = 'error'
			status.note = `sync guard: ${String(error)}`
		}

		// 5. The theme store reads the Nitro check when it starts and then waits
		// for a user update. Nudge it so the unlocked answer is picked up now.
		const nudgeUserStore = () => {
			try {
				const userStore = (Stores as any)?.UserStore
				if (typeof userStore?.emitChange === 'function') userStore.emitChange()
			} catch (error) {
				plugin.reportError(`user store nudge: ${String(error)}`)
			}
		}

		nudgeUserStore()
		setTimeout(nudgeUserStore, 2000)

		// 6. Put the saved colour theme back once the app has finished loading.
		setTimeout(() => {
			const saved = storage.cache?.preset
			if (!on() || typeof saved !== 'number') return

			try {
				Dispatcher.dispatch({
					type: 'UPDATE_BACKGROUND_GRADIENT_PRESET',
					presetId: saved,
				})
			} catch (error) {
				plugin.reportError(`restore theme: ${String(error)}`)
			}
		}, 3000)
	},

	SettingsComponent,
})
