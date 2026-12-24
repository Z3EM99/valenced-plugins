import { getModules } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { Fragment, cloneElement, isValidElement } from 'react'
import { Image, Platform, View } from 'react-native'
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
let actionsPatched = false
/**
 * Discord's own blur view, on iOS only. There it is a real backdrop blur that
 * needs no target view and no patch of the chat screen, so the bar can simply
 * draw it. On Android the same view only blurs when it is handed a view id, and
 * aiming one at the chat screen crashed the app, so that path is never
 * registered there at all.
 */
let BlurView: any = null

/** The backdrop blur is an iOS path and nothing else. */
const iosBlur = (): boolean => {
	try {
		return Platform.OS === 'ios' && BlurView != null
	} catch {
		return false
	}
}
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
		say('Transparent Chat start called')
		storage = jsonStorage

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
						say('Transparent Chat is dressing the message bar')
					} catch (error) {
						warn(`could not patch ChatInput: ${String(error)}`)
					}
				}),
			)
		} catch (error) {
			warn(`could not find ChatInput: ${String(error)}`)
		}

		// The backdrop blur, on iOS only. On Android this block returns before any
		// lookup is registered, so that build can not reach the blur at all.
		if (Platform.OS !== 'ios') {
			say('the backdrop blur is iOS only, so nothing is registered here')
		} else {
			try {
				cleanup(
					getModules(withComponentDefault('VisualEffectView'), exports => {
						const found = exports?.default
						if (found == null) return
						BlurView = found
						say('Transparent Chat found the blur view')
					}),
				)
			} catch (error) {
				warn(`could not look up the blur view: ${String(error)}`)
			}
		}

		// The action buttons on the right of the input row (apps, gift, expression,
		// emoji, send) each carry the app's secondary card colour, so they sit on
		// their own opaque strip while the rest of the bar is glass. They are drawn
		// by their own component, which the bar's tree walk can not reach, so that
		// colour is stripped where the row is rendered.
		try {
			cleanup(
				getModules(withNamedDefault('ChatInputActions'), exports => {
					if (actionsPatched) return
					const Actions = (exports as any)?.default ?? exports
					if (typeof Actions?.type !== 'function') return

					const hook = function (
						this: unknown,
						args: unknown[],
						original: (...params: unknown[]) => unknown,
					) {
						const tree = Reflect.apply(original, this, args)
						if (!settings().enabled) return tree
						try {
							return clearActionButtons(tree as ReactNode)
						} catch (error) {
							warn(`could not clear the action buttons: ${String(error)}`)
							return tree
						}
					}

					cleanup(instead(Actions, 'type', hook as any))
					actionsPatched = true
					say('Transparent Chat can clear the action buttons')
				}),
			)
		} catch (error) {
			warn(`could not find the action buttons: ${String(error)}`)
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
						say('Transparent Chat is dressing the reply banner')
					} catch (error) {
						warn(`could not patch the reply banner: ${String(error)}`)
					}
				}),
			)
		} catch (error) {
			warn(`could not find the reply banner: ${String(error)}`)
		}

		say('Transparent Chat started')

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
						say('Transparent Chat can clear the bottom strip')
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
				{realBlurLayer(glass.frost) ?? (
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

/** Which part of the composer carries the glass. */
type Surface = 'bar' | 'band'

/** What one walk of the composer found, and whether it dressed anything. */
interface Pass {
	mode: Surface
	dressed: boolean
}

let dressedSurface: Surface | null = null
let missingSurface = false

/**
 * Walks the message bar's own render output and adds the glass to it.
 *
 * The client has moved under this plugin once already. It used to draw a
 * rounded input box that carried the whole bar; it now draws a flat band with
 * the input inside child components. So the glass goes on whichever of the two
 * the composer actually has, and every fill the client paints around it is
 * cleared first: the glass only tints, so an opaque panel left in place is
 * exactly what made the bar read black.
 */
function decorate(node: ReactNode): ReactNode {
	const mode: Surface = containsInputBox(node) ? 'bar' : 'band'
	const pass: Pass = { mode, dressed: false }
	const strict = walkComposer(node, pass, false)
	if (pass.dressed) {
		noteSurface(mode)
		return strict
	}

	// Nothing the composer used to draw is here any more. Take the outermost
	// panel that still paints a fill, so the bar reads as glass whatever shape
	// the client gives it next.
	const loose: Pass = { mode: 'band', dressed: false }
	const out = walkComposer(node, loose, true)
	if (loose.dressed) noteSurface('band')
	else noteMissing()
	return out
}

/** Says once per launch where the glass landed, so a log shows it. */
function noteSurface(mode: Surface) {
	if (dressedSurface === mode) return
	dressedSurface = mode
	record(
		'log',
		mode === 'bar'
			? 'the glass is on the input box'
			: 'the glass is on the composer band',
	)
}

/** Says once that the composer had nothing the plugin recognised. */
function noteMissing() {
	if (missingSurface) return
	missingSurface = true
	record('warn', 'no message bar was found to dress in this Discord build')
}

function walkComposer(node: ReactNode, pass: Pass, loose: boolean): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = walkComposer(child as ReactNode, pass, loose)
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

	const surface =
		pass.mode === 'bar'
			? isMessageBar(props)
			: loose
				? isFilledPanel(props)
				: isComposerBand(props)

	if (surface) {
		pass.dressed = true
		return dress(element, pass.mode)
	}

	const children = walkComposer(props.children, pass, loose)
	// Every wrapper the composer is drawn in keeps a fill of the client's own, and
	// the band behind the bar is the one that reads black. Clearing it lets the
	// chat show through; tinting it only ever tinted the client's colour.
	const flat = flatten(props.style)
	const clear = !!flat && typeof flat.backgroundColor === 'string'
	const style = clear
		? [props.style, { backgroundColor: 'transparent' }]
		: props.style

	return children === props.children && !clear
		? node
		: cloneElement(element, { style, children })
}

/** True when the composer draws a rounded input box somewhere inside it. */
function containsInputBox(node: ReactNode): boolean {
	if (Array.isArray(node)) return node.some(containsInputBox)
	if (!isValidElement(node)) return false
	const props = (node as ReactElement<BarProps>).props
	if (!props) return false
	return isMessageBar(props) || containsInputBox(props.children)
}

/**
 * The flat band the client paints under the bar: it carries the chat's own
 * background colour and a hairline along its top edge, which is enough to know
 * it without depending on the input box's shape.
 */
function isComposerBand(props: BarProps): boolean {
	const flat = flatten(props.style)
	if (!flat || typeof flat.backgroundColor !== 'string') return false
	if (typeof flat.borderTopWidth === 'number') return true
	return flat.overflow === 'hidden' && typeof flat.borderRadius === 'number'
}

/** Any panel in the composer that paints a fill of its own. */
function isFilledPanel(props: BarProps): boolean {
	const flat = flatten(props.style)
	return (
		!!flat && typeof flat.backgroundColor === 'string' && props.children != null
	)
}

/**
 * The glass itself: the tinted box, the frost layer under the content, and the
 * veil, highlight and lip painted over the content so the whole bar is covered
 * no matter which panels Discord draws inside it.
 */
/**
 * Discord's own blur view, drawn as the bar's glass. On iOS it blurs whatever is
 * behind it, so it needs no target view and nothing about the chat screen is
 * touched. Anywhere else, or if the lookup failed, the caller draws the haze.
 */
function realBlurLayer(style: ViewStyle) {
	try {
		if (!iosBlur()) return null
		const Blur = BlurView
		return <Blur key="liquid-chat-real-blur" style={style} blurTheme="dark" blurAmount={1} />
	} catch (error) {
		record('warn', `the blur layer could not be drawn: ${String(error)}`)
		return null
	}
}

/**
 * Strips the card colour off the action buttons so they sit on the glass. Only
 * backgrounds are touched: every other part of each button's style is kept, so
 * the row keeps its size and spacing.
 */
function clearActionButtons(node: ReactNode): ReactNode {
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const out = clearActionButtons(child as ReactNode)
			if (out !== child) changed = true
			return out
		})
		return changed ? next : node
	}

	if (!isValidElement(node)) return node

	const element = node as ReactElement<any>
	const props = element.props
	if (!props) return node

	const patch: Record<string, unknown> = {}
	for (const key of ['styleButton', 'styleButtonWrapper', 'style']) {
		const value = props[key]
		if (value === undefined) continue
		const flat = flatten(value)
		if (typeof flat?.backgroundColor === 'string') {
			patch[key] = [value, { backgroundColor: 'transparent' }]
		}
	}

	const children = clearActionButtons(props.children as ReactNode)
	if (!Object.keys(patch).length && children === props.children) return node

	return cloneElement(element, { ...patch, children } as any)
}

function dress(
	element: ReactElement<{ style?: unknown; children?: ReactNode }>,
	mode: Surface,
) {
	const current = settings()
	const glass = buildGlass(current)
	// A band runs the full width of the screen, so its corners are the client's
	// own: rounding them would cut the screen's edges. The input box keeps the
	// glass's shape, which is what the Corner slider describes.
	const box: ViewStyle =
		mode === 'band'
			? {
					...glass.box,
					borderRadius: 0,
					borderWidth: 0,
					borderColor: 'transparent',
				}
			: glass.box
	// A band is not an input box, so its padding is left alone: pulling it in was
	// what kept the box compact, and on the band it would squash the composer.
	const content =
		mode === 'band'
			? clearBackgrounds(element.props.children)
			: adjust(element.props.children)

	return cloneElement(element, {
		// The client's fill goes first: it is opaque and the glass only tints, so
		// leaving it in place is what made the bar read black.
		style: [element.props.style, { backgroundColor: 'transparent' }, box],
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
			realBlurLayer(glass.frost) ?? (
				<View key="liquid-chat-frost" pointerEvents="none" style={glass.frost} />
			),
			<View key="liquid-chat-shade" pointerEvents="none" style={glass.shade} />,
			<View key="liquid-chat-lift" pointerEvents="none" style={glass.lift} />,
			<Fragment key="liquid-chat-content">{content}</Fragment>,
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
}

/**
 * The input box: the one view in the message bar that clips its children and
 * carries its own rounded, filled background. It used to be a column; the
 * client draws it as a row now, so either direction counts and the rounded fill
 * is what identifies it.
 */
function isMessageBar(props: BarProps): boolean {
	const flat = flatten(props.style)
	if (!flat) return false
	return (
		(flat.flexDirection === 'column' || flat.flexDirection === 'row') &&
		flat.overflow === 'hidden' &&
		typeof flat.borderRadius === 'number' &&
		typeof flat.borderWidth === 'number' &&
		typeof flat.backgroundColor === 'string'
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
 * Finds a module whose default export is a component with that name, whether it
 * is a plain function or wrapped in memo, which is how the blur view ships.
 */
const withComponentDefault = (name: string): Filter<{ Result: any; Scopes: any }> => {
	const filter = createFilterGenerator(
		([wanted], _id, exports: any) => {
			const candidate = exports?.default
			if (candidate == null) return false
			const component = typeof candidate === 'function' ? candidate : candidate.type
			if (typeof component !== 'function') return false
			return component.displayName === wanted || component.name === wanted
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
