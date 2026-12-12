import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { getModules } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { getErrorStack } from '@valenced/utils/error'
import EditScreen, { EditBoundary } from './edit'
import {
	applyLayout,
	humanise,
	lockedLabels,
	type Section,
	type Settings,
} from './layout'
import { recordError, subscribe } from './state'
import { discordPalette, type Palette } from './theme'

const LIST_PATH = 'modules/settings/native/renderer/SettingListRenderer.tsx'
const PLUGIN_ID = 'com.z3em99.settings-layout'
const HARNESS_PATH = 'modules/settings/native/renderer/SettingHookHarness.tsx'

/**
 * Covers Discord's list while edit mode is on. Discord's own list stays mounted
 * underneath, so the settings navigator tears the screen down exactly as it
 * would without the plugin.
 */
const overlayStyle = (C: Palette) => ({
	position: 'absolute' as const,
	top: 0,
	left: 0,
	right: 0,
	bottom: 0,
	backgroundColor: C.bg,
	zIndex: 10,
})

/** Just enough of a navigation object for what the overlay needs. */
interface Navigation {
	addListener: (
		event: string,
		listener: (payload: {
			preventDefault?: () => void
			data?: { action?: unknown }
		}) => void,
	) => () => void
	isFocused?: () => boolean
	navigate: (name: string) => void
	dispatch: (action: unknown) => void
}

/** The settings stack's navigation, when this build exposes it. */
const useNavigation: () => Navigation | null =
	(
		ReactNavigationNative as unknown as {
			useNavigation?: () => Navigation
		}
	)?.useNavigation ?? (() => null)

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

/** The last list Discord drew, so the plugin page can show the group order. */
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

/**
 * Replaces one export of a module and puts the original back on cleanup.
 *
 * Discord's modules define their exports with getters, so a plain assignment
 * throws; the descriptor is rewritten instead. React compares the element type,
 * so swapping the export makes the list a different component: it remounts
 * instead of re-rendering with a different number of hooks, which is what broke
 * when the plugin was removed while the screen was alive.
 */
function replaceExport(
	target: Record<string, unknown>,
	key: string,
	value: unknown,
): () => void {
	const original = Object.getOwnPropertyDescriptor(target, key)

	// A descriptor that carried a getter cannot be reused with a value, so the
	// export is always redefined as a plain value and the getter is put back on
	// cleanup instead.
	const put = (next: unknown) => {
		Object.defineProperty(target, key, {
			value: next,
			writable: true,
			configurable: original?.configurable ?? true,
			enumerable: original?.enumerable ?? true,
		})
	}

	put(value)

	return () => {
		try {
			if (original?.get) Object.defineProperty(target, key, original)
			else put(original?.value)
		} catch {}
	}
}

/** Registers a finder's unsubscribe with the plugin, when it returns one. */
function stopLater(ctx: InstallContext, stop: unknown): void {
	if (typeof stop === 'function') ctx.cleanup(stop as () => void)
}

/** Keeps the text of an error so the plugin page can copy it. Never throws. */
function keepError(error: unknown, extra?: string): void {
	try {
		const stack = getErrorStack(error)
		recordError(extra ? `${stack}\n\n${extra}` : stack)
	} catch {}
}

/**
 * Records what went wrong without changing how anything behaves: the app's own
 * error reporting and Discord's error boundary keep doing exactly what they
 * did, and only the text of the last error is kept for the copy button.
 */
function installErrorRecorder(ctx: InstallContext): void {
	const utils = (globalThis as { ErrorUtils?: Record<string, unknown> })
		.ErrorUtils

	if (utils) {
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

	// Render errors land in Discord's boundary, which is what Valenced's recovery
	// screen draws from. Recording only: nothing here alters it.
	stopLater(
		ctx,
		getModules(withName('ErrorBoundary'), (mod: unknown) => {
			const proto = (mod as { prototype?: Record<string, unknown> })?.prototype
			if (!proto || typeof proto !== 'object') return

			const previous = proto.componentDidCatch
			proto.componentDidCatch = function (
				this: unknown,
				error: unknown,
				info: unknown,
			) {
				const stack = (info as { componentStack?: string } | undefined)
					?.componentStack
				keepError(error, stack ? `Component stack:${stack}` : undefined)

				if (typeof previous === 'function') {
					return (previous as (...args: unknown[]) => unknown).call(
						this,
						error,
						info,
					)
				}
			}

			ctx.cleanup(() => {
				if (previous === undefined) delete proto.componentDidCatch
				else proto.componentDidCatch = previous
			})
		}),
	)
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

	// The list itself is patched, not the screen that owns it: Discord's
	// Settings screen keeps every hook it had, in the same order, in every mode.
	stopLater(
		ctx,
		getModuleWithImportedPath(LIST_PATH, (mod: unknown) => {
			const holder = mod as Record<string, unknown>
			const exported = holder.SearchableSettingsList

			if (!exported) {
				status.error =
					'Discord moved the Settings list, so the plugin cannot draw it.'
				ctx.log('settings list module found, but its component is missing')
				return
			}

			status.overview = true

			// Whatever the module exports: a memo component, a plain component or
			// Valenced's own patched version. It is rendered as a child, so its
			// hooks stay its own.
			const Original = exported as unknown as (
				props: Record<string, unknown>,
			) => any

			const deleteGroup = (label: string) => {
				const current = ctx.get()
				ctx.set({
					...current,
					hiddenGroups: [
						...current.hiddenGroups.filter(item => item !== label),
						label,
					],
				})
			}

			const deleteRow = (label: string, id: string) => {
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
			}

			/**
			 * Every hook the plugin needs lives here, in the plugin's own
			 * component. Discord's list is rendered as a child, so its hook
			 * order never changes.
			 */
			function LayoutHost(props: Record<string, unknown>): any {
				const [, setTick] = useState(0)
				const navigation = useNavigation()
				const [focused, setFocused] = useState(
					() => navigation?.isFocused?.() ?? true,
				)
				// Whether the order on screen has changes that Done has not saved.
				const dirty = useRef(false)
				const leaving = useRef(false)

				useEffect(() => subscribe(() => setTick(tick => tick + 1)), [])

				const endEdit = useCallback(() => {
					const current = ctx.get()
					if (!current.editMode) return
					ctx.set({ ...current, editMode: false })
				}, [])

				// The overlay belongs to this screen. The moment the screen is not
				// the one in front, it goes: otherwise it keeps drawing, and taking
				// touches, over whatever screen replaced it.
				useEffect(() => {
					if (!navigation?.addListener) return

					const offFocus = navigation.addListener('focus', () => {
						setFocused(true)
					})
					const offBlur = navigation.addListener('blur', () => {
						setFocused(false)
						dirty.current = false
						endEdit()
					})

					const offRemove = navigation.addListener('beforeRemove', event => {
						if (leaving.current || !dirty.current) return

						event.preventDefault?.()

						Alert.alert(
							'Leave without saving?',
							'You moved things around but did not press Done. Leaving now keeps the order you saved before.',
							[
								{ text: 'Keep editing', style: 'cancel' },
								{
									text: 'Leave',
									style: 'destructive',
									onPress: () => {
										leaving.current = true
										dirty.current = false
										endEdit()
										navigation.dispatch(event.data?.action)
									},
								},
							],
						)
					})

					return () => {
						offFocus?.()
						offBlur?.()
						offRemove?.()
					}
				}, [navigation, endEdit])

				// Unmounting ends edit mode too, so a reload or an uninstall never
				// leaves it on.
				useEffect(() => () => endEdit(), [endEdit])

				// Done saves the order that is on screen and leaves edit mode in one
				// write, then opens the plugin's own page.
				const done = (
					order: string[],
					rows: Record<string, string[]>,
				) => {
					dirty.current = false

					try {
						const current = ctx.get()
						ctx.set({
							...current,
							groups: order,
							rows: { ...current.rows, ...rows },
							editMode: false,
						})
					} catch (error) {
						ctx.log(`could not save the layout: ${String(error)}`)
					}

					try {
						navigation?.navigate(PLUGIN_ID)
					} catch (error) {
						ctx.log(`could not open the plugin page: ${String(error)}`)
					}
				}

				const settings = ctx.get()
				const C = discordPalette()
				const node = props.node as Node | undefined
				const sections =
					node && Array.isArray(node.sections)
						? applyLayout(node.sections, settings)
						: null

				if (sections) lastSeen.sections = sections

				// Nothing below may take the Settings screen down: on any error
				// Discord's own list is drawn untouched.
				let list: unknown
				try {
					list = sections ? (
						<Original {...props} node={{ ...node, sections }} />
					) : (
						<Original {...props} />
					)
				} catch (error) {
					ctx.log(`settings list left alone: ${String(error)}`)
					keepError(error)
					return <Original {...props} />
				}

				if (!sections || !settings.editMode || !focused) return list

				const locked = lockedLabels(sections)

				return (
					<>
						{list}
						<View style={overlayStyle(C)}>
							<EditBoundary palette={C}>
								<EditScreen
									sections={sections}
									titleOf={resolveTitle}
									notice={null}
									locked={label => locked.includes(label)}
									guideSeen={settings.guideSeen}
									onGuideSeen={() => {
										const current = ctx.get()
										if (!current.guideSeen)
											ctx.set({ ...current, guideSeen: true })
									}}
									onDirtyChange={value => {
										dirty.current = value
									}}
									onDeleteGroup={deleteGroup}
									onDeleteRow={deleteRow}
									onDone={done}
								/>
							</EditBoundary>
						</View>
					</>
				)
			}

			// A plain function, not a proxy around Discord's component: React sees a
			// different element type, so removing the plugin remounts the list
			// instead of re-rendering it with another hook count.
			const Host = (props: Record<string, unknown>) => (
				<LayoutHost {...props} />
			)

			try {
				ctx.cleanup(replaceExport(holder, 'SearchableSettingsList', Host))

				if (holder.SearchableSettingsList !== Host) {
					status.overview = false
					status.error =
						'Discord locked its Settings list, so the plugin cannot draw it.'
					ctx.log('settings list module is not writable')
				}
			} catch (error) {
				status.overview = false
				status.error =
					'Discord locked its Settings list, so the plugin cannot draw it.'
				ctx.log(`could not patch the settings list: ${String(error)}`)
			}
		}),
	)
}
