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
		let lookups = 0

		const findThemePerk = () => {
			if (themePerk !== undefined) return themePerk
			if (lookups++ > 5) return themePerk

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
	},
})
