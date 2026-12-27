/*
 * Part of AI, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * AI: a sparkle beside the message box, and an answer screen with a Copy
 * button. Three things are patched, and each one is wrapped so a build that
 * does not have it leaves the plugin running rather than half dead:
 *
 *   ChatInput              what is typed in the message box
 *   ChatInputContextBar    the message he is replying to
 *   ChatInputActions       the row of buttons, where the sparkle goes
 */
import { getModules } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { Fragment, cloneElement, isValidElement } from 'react'
import { scanComposer, scanReply } from './capture'
import { aiHost } from './host'
import { log, noteError } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS } from './store'
import type { Filter, FilterGenerator } from '@valenced/modules/finders/filters'
import type { ReactElement, ReactNode } from 'react'
import type { Settings } from './store'

type Any = Record<string, any>

let chatPatched = false
let replyPatched = false
let actionsPatched = false

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DEFAULTS },

	start({ cleanup, jsonStorage, logger }) {
		bind(jsonStorage)
		log('AI 1.0.0 started')
		logger.log('AI 1.0.0 started')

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

		// The sparkle, in the row of buttons beside the message box.
		try {
			cleanup(
				getModules(withNamedDefault('ChatInputActions'), (exports: Any) => {
					if (actionsPatched) return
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
						actionsPatched = true
						log('the sparkle is beside the message box')
					} catch (error) {
						noteError('patching ChatInputActions', error)
					}
				}),
			)
		} catch (error) {
			noteError('finding ChatInputActions', error)
		}

		probeDmList()

		log('AI is ready')
	},

	SettingsComponent,
})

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

/**
 * A list of the DM list's possible names, logged and nothing else.
 *
 * The entry in the DM list he asked for needs the component Discord draws that
 * list with, and its name is not in the API the plugin can read. Guessing a
 * patch would risk the list itself, so this only reports which names exist: one
 * Copy log then says exactly what to hook in the next version.
 */
const DM_LIST_NAMES = [
	'DirectMessagesScreen',
	'DirectMessagesList',
	'PrivateChannelsScreen',
	'ChannelListScreen',
	'ChannelList',
	'ChatsScreen',
]

function probeDmList(): void {
	for (const name of DM_LIST_NAMES) {
		try {
			getModules(withName(name), () => {
				log(`dm list: found a component named ${name}`)
			})
		} catch (error) {
			noteError(`dm list ${name}`, error)
		}
	}
}
