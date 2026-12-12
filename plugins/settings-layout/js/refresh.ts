import { refreshSettings } from '@valenced/discord/modules/settings'

/**
 * Whether this build exposes Valenced's refresh hook to plugins. Checked once,
 * and reported in the copied log, because a missing export fails silently.
 */
export const canRefresh = typeof refreshSettings === 'function'

/** Asks Discord to rebuild its Settings rows. True when it was asked. */
export function askDiscordToRebuild(): boolean {
	if (!canRefresh) return false

	try {
		refreshSettings()
		return true
	} catch {
		return false
	}
}
