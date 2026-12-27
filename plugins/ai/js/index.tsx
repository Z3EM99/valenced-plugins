/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * AI: a sparkle beside the message box, an AI row above the DM list, and one
 * answer screen with a Copy button. Every patch is wrapped, so a build that
 * does not have one of these screens leaves the plugin running rather than half
 * dead:
 *
 *   ChatInput              what is typed in the message box
 *   ChatInputContextBar    the message he is replying to
 *   ChatInputRightActions  the row of buttons, where the sparkle goes
 *   MessagesHeader         the DM list, under which the AI row goes
 */
import { getModules } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { Fragment, cloneElement, isValidElement } from 'react'
import { scanComposer, scanReply } from './capture'
import { installDmRow } from './dmrow'
import { findModule } from './find'
import { aiHost } from './host'
import { log, noteError } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Filter, FilterGenerator } from '@valenced/modules/finders/filters'
import type { ReactElement, ReactNode } from 'react'
import type { Settings } from './store'

type Any = Record<string, any>

const RIGHT_ACTIONS =
	'modules/chat_input/native/action_buttons/ChatInputRightActions.tsx'

let chatPatched = false
let replyPatched = false
let buttonPatched = false

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DEFAULTS },

	start({ cleanup, jsonStorage, logger }) {
		bind(jsonStorage)
		log('AI 1.0.2 started')
		logger.log('AI 1.0.2 started')

		cleanup(() => bind(null))

		// What he has typed. Read from the message box's own render output, so
		// nothing about his typing changes.
		try {
			cleanup(
				getModules(withName('ChatInput'), (ChatInput: Any) => {
					if (chatPatched) return
					if (typeof ChatInput?.type !== 'function') return
					try {
						const hook = function (
							this: unknown,
							args: unknown[],
							original: (...params: unknown[]) => unknown,
						) {
							const tree = Reflect.apply(original, this, args)
							try {
								return scanComposer(tree as ReactNode) as ReactNode
							} catch (error) {
								noteError('message box', error)
								return tree as ReactNode
							}
						}
						cleanup(instead(ChatInput, 'type', hook as any))
						chatPatched = true
						log('reading the message box')
					} catch (error) {
						noteError('patching ChatInput', error)
					}
				}),
			)
		} catch (error) {
			noteError('finding ChatInput', error)
		}

		// The message he is replying to, taken from the reply banner's props.
		try {
			cleanup(
				getModules(withNamedDefault('ChatInputContextBar'), (exports: Any) => {
					if (replyPatched) return
					const Bar = exports?.default ?? exports
					if (typeof Bar?.type !== 'function') return
					try {
						const hook = function (
							this: unknown,
							args: unknown[],
							original: (...params: unknown[]) => unknown,
						) {
							try {
								scanReply(args?.[0])
							} catch (error) {
								noteError('reply banner', error)
							}
							return Reflect.apply(original, this, args)
						}
						cleanup(instead(Bar, 'type', hook as any))
						replyPatched = true
						log('reading the reply banner')
					} catch (error) {
						noteError('patching ChatInputContextBar', error)
					}
				}),
			)
		} catch (error) {
			noteError('finding ChatInputContextBar', error)
		}

		// The sparkle, in the row of buttons beside the message box. The path is
		// the one the community plugins patch for the same row; the name is the
		// fallback for a build that moved the file.
		cleanup(
			findModule(RIGHT_ACTIONS, ['ChatInputRightActions'], (mod: Any) => {
				if (buttonPatched) return
				try {
					if (patchRender(cleanup, mod, injectHost)) {
						buttonPatched = true
						log('the sparkle is beside the message box')
					}
				} catch (error) {
					noteError('patching the action buttons', error)
				}
			}),
		)

		if (!buttonPatched) {
			try {
				cleanup(
					getModules(withNamedDefault('ChatInputActions'), (exports: Any) => {
						if (buttonPatched) return
						const Actions = exports?.default ?? exports
						if (typeof Actions?.type !== 'function') return
						try {
							const hook = function (
								this: unknown,
								args: unknown[],
								original: (...params: unknown[]) => unknown,
							) {
								const tree = Reflect.apply(original, this, args)
								try {
									return injectHost(tree as ReactNode)
								} catch (error) {
									noteError('placing the button', error)
									return tree as ReactNode
								}
							}
							cleanup(instead(Actions, 'type', hook as any))
							buttonPatched = true
							log('the sparkle is beside the message box (by name)')
						} catch (error) {
							noteError('patching ChatInputActions', error)
						}
					}),
				)
			} catch (error) {
				noteError('finding ChatInputActions', error)
			}
		}

		// The AI row above the DM list.
		try {
			installDmRow(cleanup)
		} catch (error) {
			noteError('finding the Messages header', error)
		}

		log('AI is ready')
	},

	SettingsComponent,
})

/** Wraps a component's render output, whichever way the module exports it. */
function patchRender(
	cleanup: (fn: () => unknown) => unknown,
	mod: Any,
	wrap: (output: ReactNode) => ReactNode,
): boolean {
	const target = mod?.default
	const host =
		typeof target?.type === 'function'
			? { object: target, key: 'type' }
			: typeof mod === 'function'
				? { object: mod, key: 'default' }
				: typeof target === 'function'
					? { object: mod, key: 'default' }
					: null
	if (!host) return false

	const hook = function (
		this: unknown,
		args: unknown[],
		original: (...params: unknown[]) => unknown,
	) {
		const tree = Reflect.apply(original, this, args)
		try {
			return wrap(tree as ReactNode)
		} catch (error) {
			noteError('wrapping the render', error)
			return tree as ReactNode
		}
	}

	cleanup(instead(host.object, host.key, hook as any))
	return true
}

/** Puts the button and its screen into the row of action buttons. */
function injectHost(tree: ReactNode): ReactNode {
	const host = aiHost()

	if (Array.isArray(tree)) return [...tree, host]

	if (!isValidElement(tree)) return <Fragment>{tree}{host}</Fragment>

	const element = tree as ReactElement<{ children?: ReactNode }>
	const props = element.props
	const children = props?.children

	if (element.type === Fragment || children !== undefined) {
		if (Array.isArray(children)) {
			return cloneElement(element, { children: [...children, host] })
		}
		if (children === undefined || children === null) {
			return cloneElement(element, { children: host })
		}
		return cloneElement(element, { children: [children, host] })
	}

	return <Fragment>{tree}{host}</Fragment>
}

type WithName = FilterGenerator<
	<P = object>(
		name: string,
	) => Filter<{
		Result: Any
		Scopes: [typeof FilterScopes.Initialized]
	}>
>

let nameFilter: WithName | undefined

/** Finds a module whose export carries that component name. */
function withName(name: string): Filter<{ Result: Any; Scopes: Any }> {
	nameFilter ??= createFilterGenerator(
		([wanted], _id, exports: Any) => {
			const type = exports?.type
			if (typeof type !== 'function') return false
			return type.displayName === wanted || type.name === wanted
		},
		([wanted]) => `com.z3em99.ai.name(${wanted})`,
		FilterScopes.Initialized,
	) as unknown as WithName
	return nameFilter(name) as unknown as Filter<{ Result: Any; Scopes: Any }>
}

/** Finds a module whose default export is a component with that name. */
function withNamedDefault(name: string): Filter<{ Result: Any; Scopes: Any }> {
	const filter = createFilterGenerator(
		([wanted], _id, exports: Any) => {
			const type = exports?.default?.type
			if (typeof type !== 'function') return false
			return type.displayName === wanted || type.name === wanted
		},
		([wanted]) => `com.z3em99.ai.default(${wanted})`,
		FilterScopes.Initialized,
	) as unknown as (name: string) => Filter<{ Result: Any; Scopes: Any }>
	return filter(name)
}
