import { React, ReactNative } from '@valenced/react'
import { VERSION, WELCOME_PATH } from './config'
import { log, noteError } from './log'
import { LookScreen } from './screen'
import SettingsComponent from './settings'
import { DefaultScreenLook, DefaultSettings, readSettings } from './store'
import { onRedraw } from './redraw'
import { themeById } from './themes'
import type { Settings } from './store'

const { StyleSheet } = ReactNative as any

/**
 * Login Look: the sign-in screen, drawn by this plugin.
 *
 * Discord's screen is wrapped, never replaced blindly. The plugin takes over
 * only when it has found Discord's own Log In and Register screens in the
 * navigator; without them it steps aside and lets Discord draw its screen
 * exactly as it always did, so a missing name can never leave someone stuck.
 */


/** Every string inside an element tree, so a button can be told by its words. */
function textOf(node: any, depth = 0): string {
	if (node == null || depth > 12) return ''
	if (typeof node === 'string' || typeof node === 'number') return String(node)
	if (Array.isArray(node)) return node.map(child => textOf(child, depth + 1)).join(' ')
	const props = node?.props
	if (!props) return ''
	return textOf(props.children, depth + 1)
}

/** Every string a node carries, its own props included: a button often keeps its
 *  label in a title or an accessibility label rather than in its children. */
function wordsOfNode(node: any): string {
	const props = node?.props
	if (!props) return ''
	const parts: string[] = []
	for (const key of ['title', 'label', 'accessibilityLabel', 'testID', 'name', 'text']) {
		const value = props[key]
		if (typeof value === 'string') parts.push(value)
	}
	return `${parts.join(' ')} ${textOf(props.children)}`
}

/** The first press handler in a tree whose own words match, or nothing. */
function findPress(node: any, pattern: RegExp, depth = 0): (() => void) | null {
	if (node == null || depth > 16) return null
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = findPress(child, pattern, depth + 1)
			if (found) return found
		}
		return null
	}
	const props = node?.props
	if (!props) return null
	if (typeof props.onPress === 'function' && pattern.test(wordsOfNode(node))) return props.onPress
	return findPress(props.children, pattern, depth + 1)
}

/** Does this tree hold a text field? A sign-in form does, the welcome screen does not. */
function holdsInput(node: any, field: any, depth = 0): boolean {
	if (node == null || depth > 16) return false
	if (Array.isArray(node)) return node.some(child => holdsInput(child, field, depth + 1))
	if (node?.type === field) return true
	return holdsInput(node?.props?.children, field, depth + 1)
}

/** His settings with every piece hidden: the look without the furniture, for
 *  drawing behind a form that has to stay usable. */
function backdropOnly(settings: Settings): Settings {
	const layout: any = {}
	for (const key of Object.keys(settings.layout)) layout[key] = { ...(settings.layout as any)[key], visible: false }
	return { ...settings, layout }
}

let storage: any = null

/**
 * He has moved past the welcome screen: either a sign-in form is on show, or a
 * tap handed the screen back. Once this is set the plugin never substitutes its
 * welcome screen again in this session, so a tap can never trap him: without it,
 * handing the screen back only lasted until Discord's next draw, three seconds
 * later, which took his form away again.
 */
let pastWelcome = false

/** Which of Discord's screens he last asked for, so a form with no words of its
 *  own can still take the look he set for it. */

/** Where the sign-in stack is right now, so a tap can tell whether it moved. */
function snapshot(nav: any): string {
	try {
		const state = nav?.getState?.()
		const current = state?.routes?.[state?.index ?? 0]?.name ?? ''
		return `${state?.index ?? 0}:${current}:${state?.routes?.length ?? 0}`
	} catch {
		return ''
	}
}

function currentSettings(): Settings {
	try {
		return readSettings(storage?.cache)
	} catch {
		return readSettings(undefined)
	}
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DefaultSettings },

	start({ jsonStorage, logger }) {
		storage = jsonStorage
		const say = (message: string) => {
			try {
				logger.log(message)
			} catch {
				// The loader's logger is a convenience, never a requirement.
			}
			log(message)
		}
		// Nothing of the plugin touches Discord's sign-in screen: no wrapper, no
		// patch, no stand-in, no drawing over it. The plugin is the page he edits.
		say(`Login Look ${VERSION} started; the sign-in screen is Discord's own`)
	},

	SettingsComponent,
})
