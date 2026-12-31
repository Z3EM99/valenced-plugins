/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The reload guard: while this plugin runs, a prompt that only asks for a reload is not shown.
 * It is replaced with a toast that says so.
 *
 * What is patched is one plain function on one plain object - AlertActionCreators.openAlert -
 * not a React component, not a screen, and not anything in the settings config. Every prompt is
 * read first and passed straight through to the app unless its title or its text says reload, so
 * every other dialog in the app is untouched. Anything that goes wrong is caught and the prompt
 * is shown as the app meant it to be.
 */
import { AlertActionCreators, ToastActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { createElement } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { usable } from './live'
import { log, noteError } from './log'

type Any = Record<string, any>

/**
 * What a prompt has to say to be taken for a reload prompt: its title says reload, or its body
 * says "reload required". A body that only mentions a reload in passing - our own updates dialog
 * says "starts after one reload" - is left alone, because that dialog is the list of updates.
 */
const TITLE_SAYS_RELOAD = /reload/i
const BODY_SAYS_RELOAD_REQUIRED = /reload\s+required/i
/** The words on the toast that takes its place. */
const SKIPPED = 'Reload Skipped By Plugin Manager'

/** The one line, for the log, out of a prompt. */
let lastText = ''

/** Everything an alert element says in its title and its body, to a few levels down. */
function textOf(value: any, depth = 0): string {
	if (depth > 5 || value == null) return ''
	if (typeof value === 'string') return value
	if (typeof value === 'number') return String(value)
	if (Array.isArray(value)) return value.map(item => textOf(item, depth + 1)).join(' ')
	const props = (value as Any)?.props
	if (!props) return ''
	return [
		textOf(props.title, depth + 1),
		textOf(props.content, depth + 1),
		textOf(props.children, depth + 1),
	]
		.filter(Boolean)
		.join(' ')
}

/** The glass strip the toast shows. */
let styles: Record<string, any> | undefined

function getStyles(): Record<string, any> {
	if (!styles) {
		try {
			styles = StyleSheet.create({
				toast: {
					flexDirection: 'row',
					alignItems: 'center',
					paddingVertical: 8,
					paddingHorizontal: 12,
					borderRadius: 14,
					backgroundColor: 'rgba(255, 255, 255, 0.12)',
					borderWidth: StyleSheet.hairlineWidth,
					borderColor: 'rgba(255, 255, 255, 0.24)',
				},
				text: {
					color: '#ffffff',
					fontSize: 14,
					fontWeight: '600',
				},
			})
		} catch {
			styles = {}
		}
	}
	return styles
}

/** Says, through the app's own toast, that the reload was skipped. */
function saySkipped(): void {
	const styles = getStyles()
	const Text_ = usable((Design as Any)?.Text)
	const body = Text_
		? createElement(Text_, { variant: 'body-md/semibold', color: 'text-strong' } as Any, SKIPPED)
		: createElement(Text, { style: styles.text }, SKIPPED)
	try {
		ToastActionCreators.open('com.z3em99.plugin-manager.reload-skipped', {
			text: createElement(View, { style: styles.toast }, body),
			duration: 3000,
		} as Any)
	} catch (error) {
		noteError('guard: showing the skipped toast', error)
	}
}

/** What is put back when the plugin stops. */
let restore: (() => void) | null = null

/** The last prompt that was replaced, for the log and for anyone who asks. */
export function lastIntercepted(): string {
	return lastText
}

/** Takes over the app's alert entry point, and gives it back on stop. */
export function guardReloadPrompts(cleanup: (fn: () => unknown) => unknown): void {
	putBack()
	cleanup(() => {
		putBack()
		log('guard: reload prompts are the app\'s again')
	})

	try {
		const actions = AlertActionCreators as Any
		const original = actions?.openAlert
		if (typeof original !== 'function') {
			log('guard: this build has no alert entry point, so nothing is intercepted')
			return
		}

		const patched = (key: Any, element: Any) => {
			try {
				const props = (element as Any)?.props
				const title = textOf(props?.title)
				const body = `${textOf(props?.content)} ${textOf(props?.children)}`
				if (TITLE_SAYS_RELOAD.test(title) || BODY_SAYS_RELOAD_REQUIRED.test(body)) {
					lastText = `${title} ${body}`.replace(/\s+/g, ' ').trim().slice(0, 200)
					log(`guard: a reload prompt was intercepted and replaced: ${lastText}`)
					saySkipped()
					return undefined
				}
			} catch (error) {
				noteError('guard: reading a prompt', error)
			}
			// Everything else is the app's, exactly as it was.
			return original.call(actions, key, element)
		}

		// The app's module object is reached through a live proxy, which hands back a fresh bound
		// copy on every read, so the patch is verified by the call path rather than by identity.
		actions.openAlert = patched
		if (typeof actions.openAlert !== 'function') throw new Error('the entry point is gone')
		restore = () => {
			actions.openAlert = original
			restore = null
		}
		log('guard: reload prompts are intercepted from now on')
	} catch (error) {
		noteError('guard: installing the reload guard', error)
		log('guard: the guard is off, so reload prompts show as the app means them to')
	}
}

/** Puts the app's alert entry point back. */
function putBack(): void {
	try {
		restore?.()
	} catch (error) {
		noteError('guard: putting the alert entry point back', error)
	}
}
