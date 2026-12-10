import { Stores, onFluxEventDispatched } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import type { JsonStorage } from '@valenced/json-storage'

interface Settings {
	enabled: boolean
}

interface ProductCatalog {
	canUserUse(perk: unknown, user?: unknown): boolean
}

interface PerkModule {
	Perk: Record<string, number>
}

interface MobileThemesUtils {
	isNitroGatedMobileTheme(theme: unknown): boolean
}

interface PremiumUtils {
	canUseClientThemes(user?: unknown): boolean
}

interface ClientThemeSettingsModule {
	ClientThemeSettings: {
		getSetting(): { backgroundGradientPresetId?: number | null } | undefined
	}
}

interface ClientTheme {
	backgroundGradientPresetId?: number | null
}

interface ThemeStoreLike {
	systemTheme?: string
	getSyncedClientTheme?(systemTheme: string): ClientTheme | undefined
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: { enabled: true },
	},

	start({ cleanup, jsonStorage, plugin }) {
		const storage = jsonStorage as JsonStorage<Settings>
		const on = () => storage.cache?.enabled ?? true

		// The colour themes are one perk. Its number lives in the Perk enum, so read
		// it from there instead of hardcoding a value that can move between builds.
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
				plugin.reportError(`perk lookup: ${String(error)}`)
			}

			return themePerk
		}

		findThemePerk()

		// 1. canUserUse(perk, user) is Discord's premium check for every perk in the
		// app. Answer true for the theme perk and nothing else: any other perk, and
		// any call whose first argument is not that exact number, goes to the
		// original untouched.
		cleanup(
			getModules(withProps<ProductCatalog>('canUserUse'), catalog => {
				if (typeof catalog?.canUserUse !== 'function') {
					return
				}

				try {
					cleanup(
						instead(catalog, 'canUserUse', function (args, original) {
							try {
								if (on()) {
									const perk = findThemePerk()
									if (perk !== undefined && args[0] === perk) return true
								}
							} catch {
								// Fall through to Discord's own answer.
							}

							return original.apply(this, args)
						}),
					)
				} catch (error) {
					plugin.reportError(`canUserUse: ${String(error)}`)
				}
			}),
		)

		// 2. isNitroGatedMobileTheme(theme) draws the lock over a theme. It is only
		// ever asked about a theme object, so answer only for one: an object with a
		// `type` field. Anything else falls through to the original.
		cleanup(
			getModules(withProps<MobileThemesUtils>('isNitroGatedMobileTheme'), utils => {
				if (typeof utils?.isNitroGatedMobileTheme !== 'function') {
					return
				}

				try {
					cleanup(
						instead(utils, 'isNitroGatedMobileTheme', function (args, original) {
							try {
								const theme = args[0]
								if (on() && theme !== null && typeof theme === 'object' && 'type' in theme) {
									return false
								}
							} catch {
								// Fall through to Discord's own answer.
							}

							return original.apply(this, args)
						}),
					)
				} catch (error) {
					plugin.reportError(`isNitroGatedMobileTheme: ${String(error)}`)
				}
			}),
		)

		// 3. canUseClientThemes(user) is the flag that decides whether a picked theme
		// is applied or only previewed. On this build the export is a read-only
		// property, so a plain assignment throws; write it the way the descriptor
		// allows, and if it allows nothing, leave it alone. The theme renders through
		// patch 4 either way, so a frozen export costs nothing but is never an error.
		try {
			getModules(withProps<PremiumUtils>('canUseClientThemes'), utils => {
				const target = utils as unknown as Record<string, unknown>
				const original = target?.canUseClientThemes

				if (typeof original !== 'function') {
					return
				}

				const patched = function (this: unknown, ...args: unknown[]) {
					try {
						if (on()) return true
					} catch {
						// Fall through to Discord's own answer.
					}

					return (original as (...rest: unknown[]) => unknown).apply(this, args)
				}

				const descriptor = Object.getOwnPropertyDescriptor(target, 'canUseClientThemes')

				if (descriptor?.writable) {
					target.canUseClientThemes = patched
					cleanup(() => {
						target.canUseClientThemes = original
					})
				} else if (descriptor?.configurable) {
					Object.defineProperty(target, 'canUseClientThemes', { ...descriptor, value: patched })
					cleanup(() => {
						Object.defineProperty(target, 'canUseClientThemes', descriptor)
					})
				}
			})
		} catch (error) {
			plugin.reportError(`canUseClientThemes: ${String(error)}`)
		}

		// 4. The per-mode theme slot. With per-mode theming on, Discord draws the
		// background from ThemeStore.getSyncedClientTheme(systemTheme), and that map
		// stays empty on this phone because the theme is never synced to the account.
		// Mirror the theme Discord itself has recorded as picked into that slot.
		//
		// Read only: nothing here patches a settings getter or writes anything.
		let settingsModule: ClientThemeSettingsModule | undefined
		let settingsLookups = 0

		const pickedPreset = () => {
			try {
				if (!settingsModule && settingsLookups++ < 6) {
					getModules(withProps<ClientThemeSettingsModule>('ClientThemeSettings'), module => {
						if (typeof module?.ClientThemeSettings?.getSetting === 'function') {
							settingsModule = module
						}
					})
				}

				const setting = settingsModule?.ClientThemeSettings?.getSetting?.()
				const id = setting?.backgroundGradientPresetId
				return typeof id === 'number' ? id : undefined
			} catch {
				return undefined
			}
		}

		let cachedTheme: { id: number; value: ClientTheme } | undefined

		try {
			const themeStore = (Stores as any)?.ThemeStore as ThemeStoreLike | undefined

			if (typeof themeStore?.getSyncedClientTheme === 'function') {
				cleanup(
					instead(themeStore, 'getSyncedClientTheme', function (args, original) {
						const value = original.apply(this, args)

						try {
							if (!on()) return value
							if (typeof args[0] !== 'string') return value
							if (value != null) return value

							const id = pickedPreset()
							if (id === undefined) return value

							if (!cachedTheme || cachedTheme.id !== id) {
								cachedTheme = { id, value: { backgroundGradientPresetId: id } }
							}

							return cachedTheme.value
						} catch {
							return value
						}
					}),
				)
			}
		} catch (error) {
			plugin.reportError(`theme store: ${String(error)}`)
		}

		// 5. Keep the theme off the account. Discord writes a picked client theme
		// into the synced appearance settings unless the appearance section is marked
		// as not synced, so mark it that way before the payload reaches the stores.
		// This only watches one event type and only reads the payload it is given.
		try {
			cleanup(
				onFluxEventDispatched('SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE', payload => {
					try {
						if (!on()) return payload

						const appearance = (payload as any)?.changes?.appearance
						if (!appearance || appearance.shouldSync === false) return payload

						const picked = appearance.settings?.clientThemeSettings?.backgroundGradientPresetId
						if (typeof picked !== 'number') return payload

						appearance.shouldSync = false
					} catch {
						// Leave the payload alone.
					}

					return payload
				}),
			)
		} catch (error) {
			plugin.reportError(`sync guard: ${String(error)}`)
		}
	},
})
