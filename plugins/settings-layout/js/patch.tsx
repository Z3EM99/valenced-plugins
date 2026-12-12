import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { instead } from '@valenced/patcher'
import { getErrorStack } from '@valenced/utils/error'
import { applyLayout, humanise, type Section, type Settings } from './layout'
import { recordError } from './state'

const UTILS_PATH = 'modules/settings/native/renderer/SettingRendererUtils.tsx'
const HARNESS_PATH = 'modules/settings/native/renderer/SettingHookHarness.tsx'

export interface InstallContext {
	cleanup: (fn: () => void) => void
	get: () => Settings
	set: (next: Settings) => void
	log: (message: string) => void
}

/** What the plugin's own page reports about the patch. */
export const status = {
	overview: false,
	titles: false,
	config: false,
	error: '',
}

let titleOf = (id: string) => humanise(id)

/** The last list Discord drew, so the editor has something to draw. */
export const lastSeen: { sections: Section[] } = { sections: [] }

/** Discord's own title for a setting, falling back to a readable id. */
export function resolveTitle(id: string): string {
	if (!id) return ''
	try {
		return titleOf(id)
	} catch {
		return humanise(id)
	}
}

interface Node {
	sections?: Section[]
	[key: string]: unknown
}

/** Registers a finder's unsubscribe with the plugin, when it returns one. */
function stopLater(ctx: InstallContext, stop: unknown): void {
	if (typeof stop === 'function') ctx.cleanup(stop as () => void)
}

/** Keeps the text of an error so the plugin page can copy it. Never throws. */
function keepError(error: unknown): void {
	try {
		recordError(getErrorStack(error))
	} catch {}
}

/**
 * Keeps the last error, so the plugin page can copy it in one tap. This wraps
 * the app's own error reporting and nothing else: no component is touched.
 */
function installErrorRecorder(ctx: InstallContext): void {
	const utils = (globalThis as { ErrorUtils?: Record<string, unknown> })
		.ErrorUtils

	if (!utils) return

	for (const key of ['reportError', 'reportFatalError']) {
		const previous = utils[key]
		if (typeof previous !== 'function') continue

		const report = previous as (error: unknown) => unknown
		utils[key] = (error: unknown) => {
			keepError(error)
			return report(error)
		}
		ctx.cleanup(() => {
			utils[key] = previous
		})
	}
}

export function installSettingsLayout(ctx: InstallContext): void {
	installErrorRecorder(ctx)

	// Discord's own titles for settings, when this build exposes the cache.
	stopLater(
		ctx,
		getModuleWithImportedPath(HARNESS_PATH, (mod: unknown) => {
			const cached = (mod as { getCachedSettingTitle?: (id: string) => string })
				?.getCachedSettingTitle
			if (typeof cached !== 'function') return

			status.titles = true
			titleOf = (id: string) => {
				try {
					return cached(id) || humanise(id)
				} catch {
					return humanise(id)
				}
			}
		}),
	)

	// Whether this build still exports the settings renderer config at all.
	stopLater(
		ctx,
		getModules(
			withProps<{ SETTING_RENDERER_CONFIG: Record<string, unknown> }>(
				'SETTING_RENDERER_CONFIG',
			),
			() => {
				status.config = true
			},
		),
	)

	// The list is reordered and trimmed by patching the plain function that
	// turns the settings tree into rows. No component is wrapped and no hook is
	// added anywhere, so nothing here can change a hook count or re-render loop.
	stopLater(
		ctx,
		getModuleWithImportedPath(UTILS_PATH, (mod: unknown) => {
			const holder = mod as Record<string, unknown>
			const build = holder.toSettingListItems

			if (typeof build !== 'function') {
				status.error =
					'Discord moved the Settings list, so the plugin cannot draw it.'
				ctx.log('settings list module found, but its builder is missing')
				return
			}

			status.overview = true

			ctx.cleanup(
				instead(
					holder as Record<string, (...args: unknown[]) => unknown>,
					'toSettingListItems',
					(args: unknown[], original: (...a: unknown[]) => unknown) => {
						const node = args[0] as Node | undefined
						let call = args

						// Nothing below may take Settings down: if anything here fails,
						// Discord's own rows are built from the arguments as they came.
						try {
							if (node && Array.isArray(node.sections)) {
								const sections = applyLayout(node.sections, ctx.get())
								lastSeen.sections = sections
								call = [{ ...node, sections }, args[1]]
							}
						} catch (error) {
							ctx.log(`settings list left alone: ${String(error)}`)
							keepError(error)
						}

						return Reflect.apply(original, undefined, call)
					},
				),
			)
		}),
	)
}
