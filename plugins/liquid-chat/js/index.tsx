import { getModules } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { Fragment, cloneElement, isValidElement, useState } from 'react'
import { Image, Platform, View, findNodeHandle } from 'react-native'
import { record } from './log'
import SettingsComponent from './settings'
import { DefaultSettings, buildGlass, buildReplyGlass, clamp, photoBlur, replyFor } from './glass'
import type { JsonStorage } from '@valenced/json-storage'
import type { Filter, FilterGenerator } from '@valenced/modules/finders/filters'
import type { FC, MemoExoticComponent, ReactElement, ReactNode } from 'react'
import type { ViewStyle } from 'react-native'
import type { Settings } from './glass'

let storage: JsonStorage<Settings>
/** The same module can be matched twice; a patch must be applied once. */
let stripPatched = false
let replyPatched = false
let realBlurPatched = false
/** Set when the last run died with the blur live, so this run leaves it alone. */
let blurBlocked = false
/** The blur has been marked live once this run, so it is not written every frame. */
let blurMarked = false

/** The app itself only blurs behind a view on Android 12 and up. */
const blurCapable = (): boolean => {
	try {
		return Platform.OS === 'android' && Number(Platform.Version) >= 31
	} catch {
		return false
	}
}

/** Whether the blur should be drawn at all right now. */
const blurArmed = (): boolean => {
	try {
		const current = settings()
		return current.realBlur === true && !blurBlocked && blurCapable()
	} catch {
		return false
	}
}
/** The native id of the view the blur should smear, recorded by the chat patch. */
let blurTarget: number | null = null
/** Discord's own blur view, looked up at runtime. Null until it is found. */
let BlurView: any = null

const settings = (): Settings => ({ ...DefaultSettings, ...storage?.cache })

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DefaultSettings },

	start({ cleanup, jsonStorage, logger }) {
		// Everything the plugin logs also lands in the in-memory buffer the settings
		// screen copies from, so a log can be shared without a screenshot.
		const say = (message: string) => {
			record('log', message)
			logger.log(message)
		}
		const warn = (message: string) => {
			record('warn', message)
			logger.warn(message)
		}
		// First line on purpose: if this never shows in the Valenced log, the
		// plugin did not load at all, which is a different problem from a throw.
		say('Liquid Chat start called')
		storage = jsonStorage

		// A launch that finds the blur still marked live means the previous run
		// ended while it was drawing, which in practice means it crashed the app.
		// The blur turns itself off here so the app keeps opening, and the log says
		// so plainly, so it can be turned back on from the settings page.
		try {
			if (settings().blurPending) {
				blurBlocked = true
				say('the real blur was on when the last run ended, so it is off now')
				void storage?.set({ realBlur: false, blurPending: false })
			}
		} catch (error) {
			warn(`could not check the blur guard: ${String(error)}`)
		}

		try {
			if (!blurCapable()) say('this Android version can not blur behind the bar')
		} catch {
			// nothing to say, the guard above already refuses the blur
		}

		// Nothing in here may throw: Valenced stops and disables a plugin whose
		// lifecycle throws, which leaves the plugin enabled-looking but dead.
		try {
			cleanup(
				getModules(withName('ChatInput'), ChatInput => {
					if (typeof ChatInput?.type !== 'function') return

					try {
						// The patcher calls a component hook with (args, original) and
						// binds `this` to the component, which the original is applied to.
						const hook = function (
							this: unknown,
							args: unknown[],
							original: (...params: unknown[]) => unknown,
						) {
							const tree = Reflect.apply(original, this, args)
							if (!settings().enabled) return tree
							try {
								return decorate(tree as ReactNode)
							} catch (error) {
								warn(`could not dress the message bar: ${String(error)}`)
								return tree
							}
						}

						cleanup(instead(ChatInput, 'type', hook as any))
						say('Liquid Chat is dressing the message bar')
					} catch (error) {
						warn(`could not patch ChatInput: ${String(error)}`)
					}
				}),
			)
		} catch (error) {
			warn(`could not find ChatInput: ${String(error)}`)
		}

		// Find Discord's own blur view and the chat screen behind the bar, so the
		// blur slider can smear what is really there. If either is missing the bar
		// keeps the haze it always had and nothing else changes.
		try {
			cleanup(
				getModules(withComponentDefault('VisualEffectView'), exports => {
					const found = exports?.default
					if (typeof found !== 'function') return
					BlurView = found
					say('Liquid Chat found the blur view')
				}),
			)
		} catch (error) {
			warn(`could not look up the blur view: ${String(error)}`)
		}

		try {
			cleanup(
				getModules(withNamedDefault('ChatView'), exports => {
					if (realBlurPatched) return
					const ChatView = (exports as any)?.default ?? exports
					if (typeof ChatView?.type !== 'function') return

					const hook = function (
						this: unknown,
						args: unknown[],
						original: (...params: unknown[]) => unknown,
					) {
						// Always called, so the hook order never changes when the switch does.
						const [, setTag] = useState<number | null>(null)
						const tree = Reflect.apply(original, this, args)
						// Nothing is wrapped unless the blur view was found and the blur is
						// armed, so a phone that can not hold it keeps today's layout.
						if (!BlurView || !blurArmed()) return tree
						try {
							return (
								<View
									style={{ flex: 1 }}
									ref={(node: unknown) => {
										try {
											const handle = node ? findNodeHandle(node as never) : null
											if (typeof handle !== 'number') return
											if (handle === blurTarget) return
											blurTarget = handle
											setTag(handle)
										} catch (error) {
											warn(`could not read the chat view: ${String(error)}`)
										}
									}}
								>
									{tree as ReactNode}
								</View>
							)
						} catch (error) {
							warn(`could not wrap the chat for the blur: ${String(error)}`)
							return tree
						}
					}

					cleanup(instead(ChatView, 'type', hook as any))
					realBlurPatched = true
					say('Liquid Chat can aim a real blur at the chat')
				}),
			)
		} catch (error) {
			warn(`could not find the chat screen: ${String(error)}`)
		}

		// The reply, edit and scheduled-message banners are drawn by Discord's own
		// context bar, in a view that paints an opaque navy panel. The bar's glass
		// only covers the input box, so that panel shows as a dark block above it.
		// Each of those banners is given the reply glass instead.
		try {
			cleanup(
				getModules(withNamedDefault('ChatInputContextBar'), exports => {
					if (replyPatched) return
					const contextBar = exports?.default ?? exports
					if (typeof contextBar?.type !== 'function') return

					try {
						const hook = function (
							this: unknown,
							args: unknown[],
							original: (...params: unknown[]) => unknown,
						) {
							const tree = Reflect.apply(original, this, args)
							const current = settings()
							if (!current.enabled) return tree
							try {
								return dressReplyBanners(tree as ReactNode, current)
							} catch (error) {
								warn(`could not dress the reply banner: ${String(error)}`)
								return tree
							}
						}

						cleanup(instead(contextBar, 'type', hook as any))
						replyPatched = true
						say('Liquid Chat is dressing the reply banner')
					} catch (error) {
						warn(`could not patch the reply banner: ${String(error)}`)
					}
				}),
			)
		} catch (error) {
			warn(`could not find the reply banner: ${String(error)}`)
		}

		say('Liquid Chat started')

		// The blue band under the composer is an Android-only strip that paints
		// Discord's own background colour over the space the home indicator sits
		// in. It is absolutely positioned inside the chat screen, so it also covers
		// the chat photo. The height stays, the colour goes.
		try {
			cleanup(
				getModules(withNamedDefault('ChannelSafeAreaBottom'), exports => {
					if (stripPatched) return
					const strip = exports?.default ?? exports
					if (typeof strip?.type !== 'function') return

					try {
						const hook = function (
							this: unknown,
							args: unknown[],
							original: (...params: unknown[]) => unknown,
						) {
							const tree = Reflect.apply(original, this, args)
							if (!settings().enabled) return tree
							try {
								return clearBackgrounds(tree as ReactNode)
							} catch (error) {
								warn(`could not clear the bottom strip: ${String(error)}`)
								return tree
							}
						}

						cleanup(instead(strip, 'type', hook as any))
						stripPatched = true
						say('Liquid Chat can clear the bottom strip')
					} catch (error) {
						warn(`could not patch the bottom strip: ${String(error)}`)
					}
				}),
			)
		} catch (error) {
			warn(`could not find the bottom strip: ${String(error)}`)
		}
	},

	SettingsComponent,
})

/**
 * Paints every background in a small tree transparent, keeping its layout. The
 * strip draws either a flat colour or a gradient, so both are cleared: a
 * gradient is a child whose `colors` prop is the thing that shows.
 */
function clearBackgrounds(node: ReactNode): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = clearBackgrounds(child as ReactNode)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement(node)) return node

	const element = node as ReactElement<Record<string, unknown>>
	const props = element.props as Record<string, unknown> | undefined
	if (!props) return node

	const flat = flatten(props.style)
	const patch: Record<string, unknown> = {}
	if (flat && typeof flat.backgroundColor === 'string') {
		patch.backgroundColor = 'transparent'
		patch.style = [props.style, { backgroundColor: 'transparent' }]
	}
	if (Array.isArray(props.colors)) {
		patch.colors = (props.colors as unknown[]).map(() => 'transparent')
	}
	if (Array.isArray(props.locations)) {
		patch.locations = (props.locations as unknown[]).map(() => 0)
	}

	const children = clearBackgrounds(props.children as ReactNode)
	const changed = Object.keys(patch).length > 0

	if (!changed && children === props.children) return node

	return cloneElement(element as ReactElement<any>, { ...patch, children })
}

/**
 * Replaces each context-bar row's own panel with the reply glass. Discord draws
 * those rows in a view whose background is an animated style, which a plugin
 * can not override, so the row's children are drawn in a plain view instead and
 * the panel goes away with it. The reply screen's own numbers build that glass,
 * so reply mode can be styled on its own.
 */
function dressReplyBanners(node: ReactNode, current: Settings): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = dressReplyBanners(child as ReactNode, current)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement(node)) return node

	const element = node as ReactElement<any>
	const children = element.props?.children as ReactNode

	if (typeName(element.type) === 'ContextBarItem') {
		const glass = buildReplyGlass(current)
		const photo = replyFor(current).image
		return (
			<View key={element.key ?? undefined} style={[glass.box, { overflow: 'hidden' }]}>
				{photo ? (
					<Image
						key="liquid-chat-reply-photo"
						source={{ uri: photo }}
						style={photoStyle as any}
						resizeMode="cover"
						blurRadius={photoBlur(replyFor(current).blur)}
					/>
				) : null}
				{(blurArmed() ? realBlurLayer(glass.frost) : null) ?? (
					<View key="liquid-chat-reply-frost" pointerEvents="none" style={glass.frost} />
				)}
				<View key="liquid-chat-reply-shade" pointerEvents="none" style={glass.shade} />
				<View key="liquid-chat-reply-lift" pointerEvents="none" style={glass.lift} />
				<View key="liquid-chat-reply-content">{children}</View>
				<View key="liquid-chat-reply-veil" pointerEvents="none" style={glass.veil} />
				<View key="liquid-chat-reply-glow" pointerEvents="none" style={glass.glow} />
				<View key="liquid-chat-reply-lip" pointerEvents="none" style={glass.lip} />
			</View>
		)
	}

	const dressed = dressReplyBanners(children, current)
	return dressed === children ? node : cloneElement(element, { children: dressed })
}

/** The name a component carries, however it was wrapped. */
function typeName(type: any): string {
	if (!type) return ''
	return type.displayName ?? type.name ?? type.type?.displayName ?? type.type?.name ?? ''
}

/** Fills the chat screen, under its content. */
const photoStyle: ViewStyle = {
	position: 'absolute',
	top: 0,
	left: 0,
	right: 0,
	bottom: 0,
}

/** Walks the message bar's own render output and adds the glass to its box. */
function decorate(node: ReactNode): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = decorate(child as ReactNode)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement(node)) return node

	const element = node as ReactElement<{ style?: unknown; children?: ReactNode }>
	const props = element.props
	if (!props) return node

	// Discord's gradient scrim behind the input is a plain navy fade that has
	// nothing to do with the glass, and it is what shows as the unthemed strip
	// under the chat. Dropping the element here keeps it out of the tree without
	// patching another module, which is what threw on a real device.
	if (isScrim(element)) return null

	// While someone is typing, Discord swaps that gradient for a plain view that
	// covers the whole composer in the scrim colour. That is what flattened the
	// bar: it is opaque, so the chat behind it disappears and the glass has
	// nothing to show. The box stays, the colour goes.
	if (isFullOverlay(props as any)) {
		return cloneElement(element, {
			style: [props.style, { backgroundColor: 'transparent' }],
		})
	}

	if (isMessageBar(props)) return dress(element)

	const children = decorate(props.children)
	// The view the bar sits in keeps Discord's own chat-input colour, which is the
	// unthemed band under the bar. Tinting it lets the glass read as one surface
	// from the bar down to the edge of the input area.
	const holdsBar = hasMessageBar(props.children)
	const style = holdsBar ? [props.style, backdrop()] : props.style

	return children === props.children && !holdsBar
		? node
		: cloneElement(element, { style, children })
}

/** The tint the bar carries, at a low alpha, for the view it sits in. */
function backdrop(): ViewStyle {
	return { backgroundColor: buildGlass(settings()).veil.backgroundColor }
}

/** True when one of the direct children is the message bar itself. */
function hasMessageBar(node: ReactNode): boolean {
	if (Array.isArray(node)) return node.some(hasMessageBar)
	if (!isValidElement(node)) return false
	const props = (node as ReactElement<BarProps>).props
	return !!props && isMessageBar(props)
}

/**
 * The glass itself: the tinted box, the frost layer under the content, and the
 * veil, highlight and lip painted over the content so the whole bar is covered
 * no matter which panels Discord draws inside it.
 */
/**
 * The blur layer. It is Discord's own blur view with the chat screen as its
 * target, so on Android 12 and up it smears what sits behind the bar instead of
 * painting a colour. Anything unexpected here falls back to nothing at all, and
 * the caller then draws the plain haze instead.
 */
function realBlurLayer(style: ViewStyle) {
	try {
		const Blur = BlurView
		if (!Blur || blurTarget == null || !blurArmed()) return null
		if (!blurMarked) {
			// Marked live until the run survives long enough to count as healthy, so
			// a crash while this is drawing turns the blur off on the next launch.
			blurMarked = true
			void storage?.set({ blurPending: true })
			setTimeout(() => {
				void storage?.set({ blurPending: false })
			}, 12000)
		}
		return (
			<Blur
				key="liquid-chat-real-blur"
				style={style}
				blurTheme="dark"
				blurAmount={1}
				android_blurTargetViewNativeId={blurTarget}
			/>
		)
	} catch (error) {
		record('warn', `the real blur layer could not be drawn: ${String(error)}`)
		return null
	}
}

function dress(element: ReactElement<{ style?: unknown; children?: ReactNode }>) {
	const current = settings()
	const glass = buildGlass(current)

	return cloneElement(element, {
		style: [element.props.style, glass.box],
		children: [
			// The photo behind the bar, inside its own rounded box: the area being
			// edited gets the picture, the rest of the chat does not.
			current.chatImage ? (
				<Image
					key="liquid-chat-bar-photo"
					source={{ uri: current.chatImage }}
					style={photoStyle as any}
					resizeMode="cover"
					blurRadius={photoBlur(current.blur)}
				/>
			) : null,
			(blurArmed() ? realBlurLayer(glass.frost) : null) ?? (
				<View key="liquid-chat-frost" pointerEvents="none" style={glass.frost} />
			),
			<View key="liquid-chat-shade" pointerEvents="none" style={glass.shade} />,
			<View key="liquid-chat-lift" pointerEvents="none" style={glass.lift} />,
			<Fragment key="liquid-chat-content">
				{adjust(element.props.children)}
			</Fragment>,
			<View key="liquid-chat-veil" pointerEvents="none" style={glass.veil} />,
			<View key="liquid-chat-glow" pointerEvents="none" style={glass.glow} />,
			<View key="liquid-chat-lip" pointerEvents="none" style={glass.lip} />,
		],
	})
}

/**
 * The bar's own panels paint over the glass and pad it out. Every background the
 * walk can reach is cleared (the ones rendered inside child components are
 * covered by the veil), and the vertical padding inside the bar is pulled in so
 * the bar stays short and compact.
 */
function adjust(node: ReactNode): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = adjust(child as ReactNode)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement(node)) return node

	const element = node as ReactElement<{ style?: unknown; children?: ReactNode }>
	const props = element.props
	if (!props) return node

	const flat = flatten(props.style)
	const patch: ViewStyle = {}

	if (typeof flat?.backgroundColor === 'string') patch.backgroundColor = 'transparent'

	const roomy = (value: unknown) => typeof value === 'number' && value > 4
	if (roomy(flat?.paddingVertical)) patch.paddingVertical = 4
	if (roomy(flat?.paddingTop)) patch.paddingTop = 4
	if (roomy(flat?.paddingBottom)) patch.paddingBottom = 4

	const children = adjust(props.children)
	const changed = Object.keys(patch).length > 0

	if (!changed && children === props.children) return node

	return cloneElement(element, {
		style: changed ? [props.style, patch] : props.style,
		children,
	})
}

/** A pointer-transparent view that covers its whole parent in one colour. */
function isFullOverlay(props: { style?: unknown; pointerEvents?: unknown }): boolean {
	if (props.pointerEvents !== 'none') return false
	const flat = flatten(props.style)
	return (
		!!flat &&
		flat.position === 'absolute' &&
		flat.top === 0 &&
		flat.left === 0 &&
		flat.right === 0 &&
		flat.bottom === 0 &&
		typeof flat.backgroundColor === 'string'
	)
}

/** True for the scrim element Discord renders behind the chat input. */
function isScrim(element: ReactElement<unknown>): boolean {
	const type = element.type as any
	if (!type) return false

	const name =
		type.displayName ?? type.name ?? type.type?.displayName ?? type.type?.name
	return name === 'ChatInputScrimGradient'
}

interface BarProps {
	style?: unknown
	children?: ReactNode
	collapsable?: boolean
	onLayout?: unknown
	onStartShouldSetResponder?: unknown
}

/**
 * The input box is the one view in the message bar that is a column, clips its
 * children and carries its own rounded background. Discord also marks it as a
 * responder target, which is the fallback when its styles are not plain objects.
 */
function isMessageBar(props: BarProps): boolean {
	const flat = flatten(props.style)

	if (flat) {
		const looksLikeInputBox =
			flat.flexDirection === 'column' &&
			flat.overflow === 'hidden' &&
			typeof flat.borderRadius === 'number' &&
			typeof flat.borderWidth === 'number' &&
			typeof flat.backgroundColor === 'string'

		if (looksLikeInputBox) return true
	}

	return (
		props.collapsable === false &&
		Array.isArray(props.style) &&
		typeof props.onLayout === 'function' &&
		'accessibilityElementsHidden' in props
	)
}

function flatten(style: unknown): Record<string, unknown> | null {
	if (!style) return null
	if (Array.isArray(style)) {
		const merged: Record<string, unknown> = {}
		for (const entry of style) {
			const flat = flatten(entry)
			if (flat) Object.assign(merged, flat)
		}
		return merged
	}
	if (typeof style !== 'object') return null
	return style as Record<string, unknown>
}

type WithName = FilterGenerator<
	<P = object>(
		name: string,
	) => Filter<{
		Result: MemoExoticComponent<FC<P>>
		Scopes: [typeof FilterScopes.Initialized]
	}>
>

/**
 * Finds a module whose default export is a memoized component with that name,
 * which is how the chat screen is exported.
 */
const withNamedDefault = (name: string): Filter<{ Result: any; Scopes: any }> => {
	const filter = createFilterGenerator(
		([wanted], _id, exports: any) => {
			const type = exports?.default?.type
			if (typeof type !== 'function') return false
			return type.displayName === wanted || type.name === wanted
		},
		([wanted]) => `com.z3em99.liquid-chat.default(${wanted})`,
		FilterScopes.Initialized,
	) as unknown as (name: string) => Filter<{ Result: any; Scopes: any }>
	return filter(name)
}

/**
 * Finds a module whose default export is a plain function component with that
 * name, which is how the blur view is exported (it is not memoized).
 */
const withComponentDefault = (name: string): Filter<{ Result: any; Scopes: any }> => {
	const filter = createFilterGenerator(
		([wanted], _id, exports: any) => {
			const candidate = exports?.default
			if (typeof candidate !== 'function') return false
			return candidate.displayName === wanted || candidate.name === wanted
		},
		([wanted]) => `com.z3em99.liquid-chat.fn(${wanted})`,
		FilterScopes.Initialized,
	) as unknown as (name: string) => Filter<{ Result: any; Scopes: any }>
	return filter(name)
}

/**
 * Finds a module by the name its component carries. Discord sets displayName on
 * most of them; the rest are named functions, so both are checked.
 */
let nameFilter: WithName | undefined

/**
 * Built on first use rather than at module scope: the script is evaluated at
 * the preInit stage, and nothing here should run before the plugin starts.
 */
const withName = (name: string): Filter<{ Result: any; Scopes: any }> => {
	nameFilter ??= createFilterGenerator(
		([wanted], _id, exports: any) => {
			const type = exports?.type
			if (typeof type !== 'function') return false
			return type.displayName === wanted || type.name === wanted
		},
		([wanted]) => `com.z3em99.liquid-chat.name(${wanted})`,
		FilterScopes.Initialized,
	) as WithName
	return nameFilter(name)
}
