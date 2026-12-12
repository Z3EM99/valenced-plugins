import { cloneElement, useEffect, useState } from 'react'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { HookPriority, instead } from '@valenced/patcher'
import EditScreen from './edit'
import {
	applyLayout,
	humanise,
	type Section,
	type Settings,
} from './layout'
import { subscribe } from './state'

const OVERVIEW_PATH =
	'modules/user_settings/overview/native/SettingsOverviewScreen.tsx'
const HARNESS_PATH = 'modules/settings/native/renderer/SettingHookHarness.tsx'

export interface InstallContext {
	cleanup: (fn: () => void) => void
	get: () => Settings
	set: (next: Settings) => void
	log: (message: string) => void
}

/** What the plugin settings page shows about the patch. */
export const status = {
	overview: false,
	titles: false,
	config: false,
	error: '',
}

let titleOf = (id: string) => humanise(id)

/** The last list Discord drew, so the plugin page can show the group order. */
export const lastSeen: { sections: Section[] } = { sections: [] }

let configLookup = (): Record<string, { useTitle?: () => string }> | null => null

/** Discord's own title for a setting, falling back to a readable id. */
export function resolveTitle(id: string): string {
	if (!id) return ''
	try {
		const config = configLookup()
		const entry = config?.[id]
		if (entry && typeof entry.useTitle === 'function') {
			const title = entry.useTitle()
			if (typeof title === 'string' && title) return title
		}
	} catch {}
	return titleOf(id)
}

interface Node {
	sections?: Section[]
	[key: string]: unknown
}

/** The settings list lives in a prop whose value is an object with sections. */
function findNode(props: unknown): [string, Node] | null {
	if (!props || typeof props !== 'object') return null
	for (const key of Object.keys(props as Record<string, unknown>)) {
		const value = (props as Record<string, unknown>)[key] as Node | undefined
		if (value && typeof value === 'object' && Array.isArray(value.sections)) {
			return [key, value]
		}
	}
	return null
}

export function installSettingsLayout(ctx: InstallContext): void {
	// Discord's own setting titles, when this build exposes them.
	stopLater(
		ctx,
		getModuleWithImportedPath(HARNESS_PATH, (mod: unknown) => {
		const cached = (mod as { getCachedSettingTitle?: (id: string) => string })
			?.getCachedSettingTitle
		if (typeof cached === 'function') {
			status.titles = true
				titleOf = (id: string) => {
					try {
						return cached(id) || humanise(id)
					} catch {
						return humanise(id)
					}
				}
			}
		}),
	)

	// The per-setting config, used for titles that have not been cached yet.
	ctx.cleanup(
		getModules(
			withProps<{ SETTING_RENDERER_CONFIG: Record<string, { useTitle?: () => string }> }>(
				'SETTING_RENDERER_CONFIG',
			),
			(mod: { SETTING_RENDERER_CONFIG: Record<string, { useTitle?: () => string }> }) => {
				status.config = true
				configLookup = () => mod.SETTING_RENDERER_CONFIG
			},
		),
	)

	stopLater(
		ctx,
		getModuleWithImportedPath(OVERVIEW_PATH, (mod: { default?: unknown }) => {
		if (typeof mod?.default !== 'function') {
			status.error = 'Discord moved the Settings list, so the plugin cannot draw it.'
			ctx.log('Settings overview module found but its component is missing')
			return
		}

		status.overview = true

		ctx.cleanup(
			instead(
				mod as Record<string, (...args: unknown[]) => unknown>,
				'default',
				(args: unknown[], original: (...a: unknown[]) => unknown) => {
					// Redraw when the stored layout changes.
					const [, setTick] = useState(0)
					useEffect(() => subscribe(() => setTick(tick => tick + 1)), [])

					const settings = ctx.get()

					// Always render Discord's own component first: its hooks have to
					// run in the same order on every render.
					const element = Reflect.apply(original, undefined, args) as {
						props?: Record<string, unknown>
					} | null

					const found = element ? findNode(element.props) : null
					if (!element || !found) return element

					const [prop, node] = found
					const sections = applyLayout(node.sections ?? [], settings)
					lastSeen.sections = sections

					if (settings.editMode) {
						return (
							<EditScreen
								sections={sections}
								titleOf={resolveTitle}
								notice={null}
								onCommitGroups={order => {
									const current = ctx.get()
									ctx.set({ ...current, groups: order })
								}}
								onCommitRows={(label, order) => {
									const current = ctx.get()
									ctx.set({
										...current,
										rows: { ...current.rows, [label]: order },
									})
								}}
								onDeleteGroup={label => {
									const current = ctx.get()
									ctx.set({
										...current,
										hiddenGroups: [
											...current.hiddenGroups.filter(item => item !== label),
											label,
										],
									})
								}}
								onDeleteRow={(label, id) => {
									const current = ctx.get()
									ctx.set({
										...current,
										hiddenRows: [
											...current.hiddenRows.filter(
												row => !(row.group === label && row.id === id),
											),
											{ group: label, id },
										],
									})
								}}
								onDone={() => {
									const current = ctx.get()
									ctx.set({ ...current, editMode: false })
								}}
							/>
						)
					}

					return cloneElement(
						element as Parameters<typeof cloneElement>[0],
						{ [prop]: { ...node, sections } } as never,
					)
				},
				{ priority: HookPriority.HIGHEST },
			),
		)
		}),
	)
}

/** Registers a finder's unsubscribe with the plugin, when it returns one. */
function stopLater(ctx: InstallContext, stop: unknown): void {
	if (typeof stop === 'function') ctx.cleanup(stop as () => void)
}
