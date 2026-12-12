import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { instead } from '@valenced/patcher'
import { getErrorStack } from '@valenced/utils/error'
import { applyLayout, humanise, idsOf, labelOf, type Section, type Settings } from './layout'
import { blocklistIds, blocklistStatus } from './blocklist'
import { canRefresh } from './refresh'
import { treeIndex } from './tree'
import { liveSettings, recordError } from './state'

const UTILS_PATH = 'modules/settings/native/renderer/SettingRendererUtils.tsx'

/**
 * The row builder must not read storage at run time: two copies of the plugin
 * module saw two different copies of the settings, so the builder acted on an
 * empty list while the page showed removals. Instead the patch is rebuilt on
 * every save with the current removals held in its own closure, and this box
 * keeps that closure reachable from whichever copy the page is running in.
 */
interface PatchBox {
	holder: Record<string, unknown> | null
	undo: (() => void) | null
	install: (() => void) | null
	snapshot: Settings | null
	log: (message: string) => void
}

const BOX_KEY = '__settingsLayoutPatch'

function patchBox(): PatchBox {
	const holder = globalThis as unknown as Record<string, PatchBox>
	if (!holder[BOX_KEY]) {
		holder[BOX_KEY] = {
			holder: null,
			undo: null,
			install: null,
			snapshot: null,
			log: () => {},
		}
	}
	return holder[BOX_KEY]
}

/** Captures the removals and rebuilds the patch so it holds them itself. */
export function refreshSnapshot(settings: Settings): void {
	const box = patchBox()
	box.snapshot = {
		...settings,
		hiddenGroups: [...(settings.hiddenGroups ?? [])],
		hiddenRows: [...(settings.hiddenRows ?? [])],
	}
	try {
		box.install?.()
	} catch {}
}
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

/** What the row builder last did, for the Copy log. */
export const diagnostics = {
	refresh: canRefresh ? 'yes' : 'no',
	hiddenGroups: 0,
	hiddenRows: 0,
	sectionsIn: 0,
	sectionsOut: 0,
	rowsIn: 0,
	rowsOut: 0,
	/** 'no' once a change has been made that the builder has not seen yet. */
	rebuiltAfterChange: 'yes',
	/** What the builder was handed, so a wrong store shows up as two numbers. */
	receivedSize: -1,
	receivedHasOurs: 'no' as 'yes' | 'no',
	treeHasOurs: 'no' as 'yes' | 'no',
	treeSample: '',
	oursSample: '',
	/** Which copy of the settings the builder acted on. */
	source: 'none',
	/** What the builder itself read as removed, and what it iterated over. */
	removals: '0 groups, 0 settings',
	removalSample: '',
	rowSample: '',
}

/** Live blocklist state, for the Copy log. */
export const blocklist = blocklistStatus


/** The last list Discord drew, so the editor has something to draw. */
export const lastSeen: { sections: Section[]; raw: Section[] } = {
	sections: [],
	raw: [],
}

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

			const box = patchBox()
			box.holder = holder
			box.log = ctx.log

			const factory = (
				args: unknown[],
				original: (...a: unknown[]) => unknown,
			) => {
						const node = args[0] as Node | undefined
						let call = args

						// Nothing below may take Settings down: if anything here fails,
						// Discord's own rows are built from the arguments as they came.
						try {
							if (node && Array.isArray(node.sections)) {
								const captured = patchBox().snapshot
								const settings = captured ?? ctx.get()
								diagnostics.source = captured ? 'captured' : 'storage'

								diagnostics.removals = `${settings.hiddenGroups.length} groups, ${settings.hiddenRows.length} settings`
								diagnostics.removalSample = [
									...settings.hiddenGroups.slice(0, 2),
									...settings.hiddenRows.slice(0, 2).map(row => row.id),
								]
									.filter(Boolean)
									.join(' | ')

								const labels: string[] = []
								for (const section of node.sections) {
									const label = labelOf(section)
									if (label) labels.push(label)
									if (labels.length >= 3) break
								}
								diagnostics.rowSample = labels.join(' | ')
								const sections = applyLayout(node.sections, settings)
								lastSeen.sections = sections
								lastSeen.raw = node.sections

								diagnostics.hiddenGroups = settings.hiddenGroups.length
								diagnostics.hiddenRows = settings.hiddenRows.length
								diagnostics.sectionsIn = node.sections.length
								diagnostics.sectionsOut = sections.length
								diagnostics.rowsIn = node.sections.reduce(
									(total, section) => total + idsOf(section).length,
									0,
								)
								diagnostics.rowsOut = sections.reduce(
									(total, section) => total + idsOf(section).length,
									0,
								)
								diagnostics.rebuiltAfterChange = 'yes'

								const passed = args[1]
								diagnostics.receivedSize =
									passed instanceof Set ? passed.size : -1
								treeIndex.appBlocklist =
									passed instanceof Set ? (passed as Set<string>) : null

								treeIndex.labelToIds.clear()
								treeIndex.titleToId.clear()
								treeIndex.ids.clear()
								for (const section of node.sections) {
									const label = labelOf(section)
									const ids = idsOf(section)
									if (label) treeIndex.labelToIds.set(label, ids)
									for (const id of ids) {
										treeIndex.ids.add(id)
										const title = resolveTitle(id)
										if (title) treeIndex.titleToId.set(title, id)
									}
								}

								const ours = blocklistIds
								diagnostics.oursSample = ours.slice(0, 3).join(', ')
								diagnostics.receivedHasOurs =
									ours.length > 0 &&
									passed instanceof Set &&
									ours.every(id => passed.has(id))
										? 'yes'
										: 'no'

								const treeIds: string[] = []
								for (const section of node.sections) {
									for (const id of idsOf(section)) treeIds.push(id)
								}
								diagnostics.treeSample = treeIds.slice(0, 3).join(', ')
								diagnostics.treeHasOurs =
									ours.length > 0 && treeIds.includes(ours[0]) ? 'yes' : 'no'

								call = [{ ...node, sections }, args[1]]
							}
						} catch (error) {
							ctx.log(`settings list left alone: ${String(error)}`)
							keepError(error)
						}

						return Reflect.apply(original, undefined, call)
					}

			const install = () => {
				try {
					box.undo?.()
				} catch {}
				box.undo = instead(
					holder as Record<string, (...args: unknown[]) => unknown>,
					'toSettingListItems',
					factory,
				) as () => void
				box.install = install
			}

			install()

			ctx.cleanup(() => {
				try {
					box.undo?.()
				} catch {}
				box.undo = null
				box.install = null
			})
		}),
	)
}
