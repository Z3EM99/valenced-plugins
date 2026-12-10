import { Dispatcher } from '@valenced/discord/common/flux'
import { Stores, onFluxEventDispatched } from '@valenced/discord/flux'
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
	updateBackgroundGradientPreset(preset: number | null): void
	updateMobilePendingThemeIndex(index: number): void
}

interface ClientThemeSettingsModule {
	ClientThemeSettings: {
		getSetting(...args: unknown[]): { backgroundGradientPresetId?: number | null } | undefined
	}
}

interface ClientTheme {
	backgroundGradientPresetId?: number | null
}

interface ThemeStoreLike {
	systemTheme?: string
	getSyncedClientTheme?(systemTheme: string): ClientTheme | undefined
}

interface BackgroundStore {
	gradientPreset?: { id?: number } | null
	addChangeListener?(listener: () => void): void
	removeChangeListener?(listener: () => void): void
}

/** Appearance lists the plain themes first; the colour themes come after them. */
const FIRST_COLOUR_THEME = 4

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: { enabled: true, preset: false },
	},

	start({ cleanup, jsonStorage, plugin, unscoped }) {
		const storage = jsonStorage as JsonStorage<Settings>
		const on = () => storage.cache?.enabled ?? true
		const savedPreset = () => {
			const saved = storage.cache?.preset
			return typeof saved === 'number' ? saved : undefined
		}

		// Two routes to the same dispatcher; the one the app hands plugins first,
		// the import as the fallback.
		const dispatcher =
			(unscoped as any)?.discord?.common?.flux?.Dispatcher ?? (Dispatcher as any)

		const themeStore = (Stores as any)?.ThemeStore as ThemeStoreLike | undefined

		// Discord keeps the applied colour theme in ThemeStore, one entry per
		// system mode, and reads it back through getSyncedClientTheme. Both calls
		// go out together so whichever path this build renders from has the theme.
		const applyTheme = (presetId: number, why: string) => {
			try {
				if (typeof dispatcher?.dispatch !== 'function') {
					throw new Error('no dispatcher')
				}

				dispatcher.dispatch({
					type: 'UPDATE_BACKGROUND_GRADIENT_PRESET',
					presetId,
				})

				const mode =
					typeof themeStore?.systemTheme === 'string' ? themeStore.systemTheme : 'dark'

				dispatcher.dispatch({
					type: 'UPDATE_SYNCED_CLIENT_THEME',
					systemTheme: mode,
					clientTheme: { backgroundGradientPresetId: presetId },
				})
			} catch (error) {
				plugin.reportError(`${why}: ${String(error)}`)
			}
		}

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

		// 1. The Nitro check itself. Everything that asks "can this user use colour
		// themes" ends up here, including the store that decides whether a picked
		// theme is applied or only previewed.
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

		// 3. Remember what was picked, so the theme can be put back later.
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

		// 4. The saved Discord setting is what the picker reads back to know which
		// theme is chosen. It stays empty on this phone (the theme is never sent to
		// the account), so report the picked theme in its place.
		cleanup(
			getModules(withProps<ClientThemeSettingsModule>('ClientThemeSettings'), module => {
				const settings = module?.ClientThemeSettings
				if (typeof settings?.getSetting !== 'function') {
					status.themeSetting = 'missing'
					return
				}

				try {
					cleanup(
						instead(settings, 'getSetting', function (args, original) {
							const value = original.apply(this, args)
							if (!on() || args.length > 0) return value

							const saved = savedPreset()
							if (saved === undefined) return value
							if (typeof value?.backgroundGradientPresetId === 'number') return value

							return { ...value, backgroundGradientPresetId: saved }
						}),
					)
					status.themeSetting = 'ready'
				} catch (error) {
					status.themeSetting = 'error'
					status.note = `theme setting: ${String(error)}`
				}
			}),
		)

		// 5. ThemeStore is where the background gradient is read from. Hand it the
		// picked theme when Discord has none of its own, so the theme is drawn from
		// the same place a Nitro theme would be.
		try {
			if (typeof themeStore?.getSyncedClientTheme === 'function') {
				cleanup(
					instead(themeStore, 'getSyncedClientTheme', function (args, original) {
						const value = original.apply(this, args)
						if (!on()) return value

						const saved = savedPreset()
						if (saved === undefined) return value
						if (typeof value?.backgroundGradientPresetId === 'number') return value

						return { ...value, backgroundGradientPresetId: saved }
					}),
				)
				status.themeSource = 'ready'
			} else {
				status.themeSource = 'missing'
			}
		} catch (error) {
			status.themeSource = 'error'
			status.note = `theme source: ${String(error)}`
		}

		// 6. Keep the theme off the account. Discord would sync it, where the same
		// Nitro check runs again, so the section is marked as not synced and the
		// theme is applied locally instead.
		try {
			cleanup(
				onFluxEventDispatched('SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE', payload => {
					if (!on()) return payload

					const appearance = (payload as any)?.changes?.appearance
					if (!appearance || appearance.shouldSync === false) return payload

					const picked = appearance.settings?.clientThemeSettings?.backgroundGradientPresetId
					if (typeof picked !== 'number') return payload

					appearance.shouldSync = false

					setTimeout(() => applyTheme(picked, 're-apply theme'), 0)

					return payload
				}),
			)
			status.syncGuard = 'ready'
		} catch (error) {
			status.syncGuard = 'error'
			status.note = `sync guard: ${String(error)}`
		}

		// 7. If anything still clears the applied theme, put the saved one back.
		try {
			const store = (Stores as any)?.ClientThemesBackgroundStore as BackgroundStore | undefined
			if (typeof store?.addChangeListener === 'function') {
				let pending = false
				const listener = () => {
					if (pending || !on()) return
					const saved = savedPreset()
					if (saved === undefined) return
					if (store.gradientPreset) return

					pending = true
					setTimeout(() => {
						pending = false
						if (on() && !store.gradientPreset) applyTheme(saved, 'restore theme')
					}, 150)
				}

				store.addChangeListener(listener)
				cleanup(() => store.removeChangeListener?.(listener))
				status.themeKeeper = 'ready'
			} else {
				status.themeKeeper = 'missing'
			}
		} catch (error) {
			status.themeKeeper = 'error'
			status.note = `theme keeper: ${String(error)}`
		}

		// 8. The theme store reads the Nitro check when it starts and then waits for
		// a user update. Nudge it so the unlocked answer is picked up now.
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

		// 9. Put the saved colour theme back once the app has finished loading, and
		// again whenever the connection comes up.
		const restore = () => {
			const saved = savedPreset()
			if (!on() || saved === undefined) return
			applyTheme(saved, 'restore theme')
		}

		setTimeout(restore, 3000)

		try {
			cleanup(
				onFluxEventDispatched('CONNECTION_OPEN', () => {
					setTimeout(restore, 500)
					return undefined
				}),
			)
		} catch (error) {
			plugin.reportError(`connection listener: ${String(error)}`)
		}
	},

	SettingsComponent,
})
