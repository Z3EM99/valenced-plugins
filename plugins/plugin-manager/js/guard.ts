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
import { live } from './live'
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

/** Says, through the app's own toast, that the reload was skipped. */
function saySkipped(): void {
	// Exactly the call the Copy log row makes, which is the one toast that works on his phone:
	// the same function, the same argument shape, a plain string in text, a key of our own.
	// The toast is drawn by the app, so its look is the app's - it cannot be made glass.
	try {
		ToastActionCreators.open('com.z3em99.plugin-manager.reload-skipped', {
			text: SKIPPED,
		})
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

/**
 * The real alert module, found by shape.
 *
 * AlertActionCreators in the app is not a plain object: it is a lazy proxy that resolves to the
 * Discord module every time it is read. Writing a property onto that proxy never reaches the
 * module the app itself calls, which is why the app's own reload dialog went straight through
 * while our plugins' prompts were caught. So the module object itself is looked up - the one
 * with both openAlert and dismissAlert on it - and the function is replaced there.
 */
function realAlertModule(): Any | undefined {
	try {
		const finders = (globalThis as Any)?.valenced?.modules?.finders
		const lookup = finders?.lookupModule
		const filters = finders?.filters
		if (typeof lookup !== 'function' || typeof filters?.withProps !== 'function') return undefined
		const found = lookup(filters.withProps('openAlert', 'dismissAlert'))
		const first = Array.isArray(found) ? found[0] : found
		if (first && typeof first.openAlert === 'function') return first
	} catch (error) {
		noteError('guard: looking for the alert module', error)
	}
	return undefined
}

/** Takes over the app's alert entry point, and gives it back on stop. */
export function guardReloadPrompts(cleanup: (fn: () => unknown) => unknown): void {
	putBack()
	cleanup(() => {
		putBack()
		log('guard: reload prompts are the app\'s again')
	})

	const patchedFor = (target: Any) => {
		const original = target.openAlert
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
			return original.call(target, key, element)
		}
		target.openAlert = patched
		if (target.openAlert !== patched) throw new Error('the property did not take the new value')
		return () => {
			target.openAlert = original
		}
	}

	// The app's own module first: that is the one its dialogs travel through.
	const module = realAlertModule()
	if (module) {
		try {
			const undo = patchedFor(module)
			restore = () => {
				undo()
				restore = null
			}
			log('guard: the app\'s alert module was found and its openAlert is intercepted')
		} catch (error) {
			noteError('guard: patching the app alert module', error)
		}
	} else {
		log('guard: the app\'s alert module was not found by shape, so only the plugin-level entry is intercepted')
	}

	// And the entry our own plugins call, so a plugin's prompt is caught either way.
	if (!restore) {
		try {
			const undo = patchedFor(live(AlertActionCreators) ?? (AlertActionCreators as Any))
			restore = () => {
				undo()
				restore = null
			}
			log('guard: the plugin-level alert entry is intercepted')
		} catch (error) {
			noteError('guard: patching the plugin-level alert entry', error)
			log('guard: the guard is off, so reload prompts show as the app means them to')
		}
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
