import { Dispatcher } from '@valenced/discord/common/flux'
import { Stores, onFluxEventDispatched } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { before, instead } from '@valenced/patcher'
import SettingsComponent from './settings'
import { runtime, status, type CustomTheme, type Settings } from './state'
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

interface ClientTheme {
	backgroundGradientPresetId?: number | null
	customUserThemeSettings?: unknown
}

interface ClientThemeSettingsModule {
	ClientThemeSettings: {
		getSetting(...args: unknown[]): ClientTheme | undefined
	}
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

interface ThemeUtils {
	getGradientHexColors?(preset: unknown): string[]
}

/** Appearance lists the plain themes first; the colour themes come after them. */
const FIRST_COLOUR_THEME = 4

/** The colour Discord paints the Settings screens with. */
const SETTINGS_BACKGROUND_TOKEN = 'mobile-actionsheet-background'

const customSettings = (theme: CustomTheme) => ({
	colors: theme.colors,
	gradientColorStops: theme.colors.map((_, index) =>
		theme.colors.length > 1 ? index / (theme.colors.length - 1) : 0,
	),
	gradientAngle: theme.gradientAngle ?? 0,
	baseMix: theme.baseMix ?? 0.5,
})

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: { enabled: true, preset: false, custom: false, paintSettings: true },
	},

	start({ cleanup, jsonStorage, plugin, unscoped }) {
		const storage = jsonStorage as JsonStorage<Settings>
		const on = () => storage.cache?.enabled ?? true
		const savedPreset = () => {
			const saved = storage.cache?.preset
			return typeof saved === 'number' ? saved : undefined
		}
		const customTheme = () => {
			const theme = storage.cache?.custom
			if (!theme || !Array.isArray(theme.colors) || theme.colors.length === 0) return undefined
			return theme
		}
		const paintSettings = () => storage.cache?.paintSettings ?? true
		const hasTheme = () => savedPreset() !== undefined || customTheme() !== undefined

		// Two routes to the same dispatcher; the one the app hands plugins first,
		// the import as the fallback.
		const common = (unscoped as any)?.discord?.common
		const dispatcher = common?.flux?.Dispatcher ?? (Dispatcher as any)
		const themeStore = (Stores as any)?.ThemeStore as ThemeStoreLike | undefined
		const tokensColors = common?.tokens?.colors ?? common?.tokens?.default?.colors

		let themeUtils: ThemeUtils | undefined
		try {
			getModules(withProps<ThemeUtils>('getGradientHexColors'), module => {
				themeUtils = module
			})
		} catch {
			themeUtils = undefined
		}

		const mode = () =>
			typeof themeStore?.systemTheme === 'string' ? themeStore.systemTheme : 'dark'

		/** What Discord reads back for "which theme is on", when the account has none. */
		const ourTheme = (): ClientTheme | undefined => {
			const custom = customTheme()
			if (custom) return { customUserThemeSettings: customSettings(custom) }

			const preset = savedPreset()
			if (preset !== undefined) return { backgroundGradientPresetId: preset }

			return undefined
		}

		const send = (payload: unknown) => {
			if (typeof dispatcher?.dispatch !== 'function') throw new Error('no dispatcher')
			dispatcher.dispatch(payload)
		}

		// Applying a theme dispatches events that come straight back to this plugin,
		// so remember what was applied and skip the repeats.
		let appliedKey = ''
		const themeKey = () =>
			JSON.stringify([savedPreset() ?? null, customTheme()?.colors ?? null])

		// Discord keeps the applied theme in ThemeStore and in the background store.
		// Both get the theme, so whichever path this build draws from has it.
		const applyTheme = (why: string) => {
			try {
				if (!on() || !hasTheme()) return

				const custom = customTheme()

				if (custom) {
					send({
						type: 'UPDATE_CUSTOM_THEME',
						customTheme: customSettings(custom),
						theme: custom.baseTheme || 'dark',
					})
					send({ type: 'UPDATE_BACKGROUND_GRADIENT_PRESET', presetId: null })
				} else {
					send({ type: 'UPDATE_BACKGROUND_GRADIENT_PRESET', presetId: savedPreset() })
				}

				send({
					type: 'UPDATE_SYNCED_CLIENT_THEME',
					systemTheme: mode(),
					clientTheme: ourTheme(),
				})

				appliedKey = themeKey()
			} catch (error) {
				plugin.reportError(`${why}: ${String(error)}`)
			}
		}

		const applyIfNeeded = (why: string) => {
			if (themeKey() === appliedKey) return
			applyTheme(why)
		}

		// Turning the plugin off has to leave the app exactly as Discord ships it.
		const restoreDiscord = () => {
			appliedKey = ''
			try {
				send({ type: 'UPDATE_BACKGROUND_GRADIENT_PRESET', presetId: null })
				send({ type: 'RESET_CUSTOM_THEME' })
				send({ type: 'CLEAR_SYNCED_CLIENT_THEMES' })
				send({
					type: 'UPDATE_SYNCED_CLIENT_THEME',
					systemTheme: mode(),
					clientTheme: undefined,
				})
			} catch (error) {
				plugin.reportError(`restore Discord theme: ${String(error)}`)
			}
		}

		runtime.apply = () => applyTheme('apply theme')
		runtime.restore = restoreDiscord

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

		// 1. The Nitro check itself.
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
								// A built-in theme wins over one built here. Skip the write
								// when it is the theme already on, so re-applying is quiet.
								if (status.lastPreset !== args[0] || customTheme()) {
									status.lastPreset = args[0]
									storage.set({ preset: args[0], custom: false })
								}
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
									storage.set({ preset: false, custom: false })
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

		// 4. The saved Discord setting is what the picker reads back.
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
							if (!hasTheme()) return value
							if (
								typeof value?.backgroundGradientPresetId === 'number' ||
								value?.customUserThemeSettings
							) {
								return value
							}

							return { ...value, ...ourTheme() }
						}),
					)
					status.themeSetting = 'ready'
				} catch (error) {
					status.themeSetting = 'error'
					status.note = `theme setting: ${String(error)}`
				}
			}),
		)

		// 5. ThemeStore is where the background gradient is read from.
		try {
			if (typeof themeStore?.getSyncedClientTheme === 'function') {
				cleanup(
					instead(themeStore, 'getSyncedClientTheme', function (args, original) {
						const value = original.apply(this, args)
						if (!on() || !hasTheme()) return value
						if (
							typeof value?.backgroundGradientPresetId === 'number' ||
							value?.customUserThemeSettings
						) {
							return value
						}

						return { ...value, ...ourTheme() }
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

		// 6. Keep the theme off the account.
		try {
			cleanup(
				onFluxEventDispatched('SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE', payload => {
					if (!on()) return payload

					const appearance = (payload as any)?.changes?.appearance
					if (!appearance || appearance.shouldSync === false) return payload

					const picked = appearance.settings?.clientThemeSettings?.backgroundGradientPresetId
					const custom = appearance.settings?.clientThemeSettings?.customUserThemeSettings
					if (typeof picked !== 'number' && !custom) return payload

					appearance.shouldSync = false

					if (typeof picked === 'number') {
						setTimeout(() => applyTheme('re-apply theme'), 0)
					}

					return payload
				}),
			)
			status.syncGuard = 'ready'
		} catch (error) {
			status.syncGuard = 'error'
			status.note = `sync guard: ${String(error)}`
		}

		// 7. If anything clears the applied theme, put it back.
		try {
			const store = (Stores as any)?.ClientThemesBackgroundStore as BackgroundStore | undefined
			if (typeof store?.addChangeListener === 'function') {
				let pending = false
				const listener = () => {
					if (pending || !on() || !hasTheme()) return
					if (store.gradientPreset) return
					if (customTheme()) return

					pending = true
					setTimeout(() => {
						pending = false
						if (on() && !store.gradientPreset) applyTheme('restore theme')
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

		// 8. Paint the Settings screens with the theme colour. Discord draws them
		// with one flat colour token, so that one token is answered with the top
		// colour of the theme.
		const themeColor = () => {
			const custom = customTheme()
			if (custom) return custom.colors[0]

			const store = (Stores as any)?.ClientThemesBackgroundStore
			const preset = store?.gradientPreset
			if (preset && themeUtils?.getGradientHexColors) {
				try {
					const hexes = themeUtils.getGradientHexColors(preset)
					if (Array.isArray(hexes) && typeof hexes[0] === 'string') return hexes[0]
				} catch {
					return undefined
				}
			}

			return undefined
		}

		try {
			const target = tokensColors?.['MOBILE_ACTIONSHEET_BACKGROUND']
			if (!target) {
				status.settingsPaint = 'missing'
			} else {
				getModules(withProps<{ useToken?: (...args: unknown[]) => unknown }>('useToken'), module => {
					if (typeof module?.useToken !== 'function') return

					try {
						cleanup(
							instead(module, 'useToken', function (args, original) {
								if (on() && paintSettings() && hasTheme()) {
									const token = args[0]
									if (token === target || token === SETTINGS_BACKGROUND_TOKEN) {
										const color = themeColor()
										if (color) return color
									}
								}

								return original.apply(this, args)
							}),
						)
						status.settingsPaint = 'ready'
					} catch (error) {
						status.settingsPaint = 'error'
						status.note = `settings paint: ${String(error)}`
					}
				})

				if (status.settingsPaint === 'waiting') status.settingsPaint = 'missing'
			}
		} catch (error) {
			status.settingsPaint = 'error'
			status.note = `settings paint: ${String(error)}`
		}

		// 9. The theme store reads the Nitro check when it starts and then waits for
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

		// 10. Put the saved theme back once the app has finished loading, and again
		// whenever the connection comes up.
		const restore = () => {
			if (!on() || !hasTheme()) return
			applyTheme('restore theme')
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

		// 11. React to the switches and to a theme built in the plugin.
		try {
			cleanup(
				storage.subscribe((update: any) => {
					if (update?.enabled === false) {
						restoreDiscord()
						return
					}

					if (update?.enabled === true || update?.preset !== undefined || update?.custom !== undefined) {
						setTimeout(() => applyIfNeeded('settings change'), 0)
					}
				}),
			)
		} catch (error) {
			status.note = `settings listener: ${String(error)}`
		}
	},

	SettingsComponent,
})
