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
 * The one prompt this guard takes: the app's own "a plugin changed, reload to apply it" dialog.
 * It is recognised by its key, or by the words in its body. Every other reload prompt - another
 * plugin asking for its own reload, our test plugin's start and stop prompts - is left alone and
 * shows as its author meant it to.
 */
const APP_RELOAD_KEY = 'plugins-require-reload'
const APP_RELOAD_BODY = /require a reload to apply changes/i
/** The words on the toast that takes its place. */
const SKIPPED = 'Reload Skipped By Plugin Manager'

/** The one line, for the log, out of a prompt. */
let lastText = ''
/** How many prompts have been written to the log, so a chatty app cannot flood it. */
let traced = 0
/** The most prompts to write to the log. */
const TRACE_LIMIT = 20

/** One line per prompt that reaches us, with its key and its title. */
function trace(key: Any, element: Any): void {
	if (traced >= TRACE_LIMIT) return
	traced += 1
	let title = ''
	try {
		title = String((element as Any)?.props?.title ?? '').slice(0, 60)
	} catch {
		title = '(no title)'
	}
	log(`trace: openAlert key=${String(key).slice(0, 40)} title="${title}"`)
}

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
 * Every module in the app that carries an openAlert, found by shape.
 *
 * AlertActionCreators in the app is a lazy proxy that resolves to a Discord module on every read,
 * so writing a property onto the proxy never reaches the module the app itself calls. The modules
 * are looked up instead and each one's openAlert is replaced, so whichever of them the app's own
 * dialogs travel through is covered.
 */
function alertModules(): Any[] {
	try {
		const finders = (globalThis as Any)?.valenced?.modules?.finders
		const lookup = finders?.lookupModule
		const filters = finders?.filters
		if (typeof lookup !== 'function' || typeof filters?.withProps !== 'function') return []
		const found = lookup(filters.withProps('openAlert'))
		const list = Array.isArray(found) ? found : found ? [found] : []
		const usable = list.filter((item: Any) => item && typeof item.openAlert === 'function')
		log(`trace: ${list.length} module(s) carry openAlert, ${usable.length} can be patched`)
		usable.slice(0, 8).forEach((item: Any, index: number) => {
			try {
				log(`trace: module[${index}] exports ${Object.keys(item).join(' ')}`)
			} catch {
				log(`trace: module[${index}] exports could not be listed`)
			}
		})
		return usable.slice(0, 8)
	} catch (error) {
		noteError('guard: looking for the alert modules', error)
		return []
	}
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
			trace(key, element)
			try {
				const props = (element as Any)?.props
				const title = textOf(props?.title)
				const body = `${textOf(props?.content)} ${textOf(props?.children)}`
				const fromApp = String(key) === APP_RELOAD_KEY || APP_RELOAD_BODY.test(body)
				if (fromApp) {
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

	const undos: Array<() => void> = []
	for (const module of alertModules()) {
		try {
			undos.push(patchedFor(module))
		} catch (error) {
			noteError('guard: patching an alert module', error)
		}
	}
	if (undos.length) {
		log(`guard: ${undos.length} alert module(s) intercepted`)
	} else {
		log('guard: no alert module was found by shape, so only the plugin-level entry is intercepted')
	}

	// And the entry our own plugins call, so a plugin's prompt is caught either way.
	try {
		const entry = live(AlertActionCreators) ?? (AlertActionCreators as Any)
		const same = undos.length > 0 && alertModules().some((module) => module === entry)
		log(`trace: the plugin-level entry is ${same ? 'the same object as' : 'a different object from'} the patched module(s)`)
		if (!same) undos.push(patchedFor(entry))
	} catch (error) {
		noteError('guard: patching the plugin-level alert entry', error)
	}

	restore = () => {
		for (const undo of undos) {
			try {
				undo()
			} catch (error) {
				noteError('guard: putting an alert module back', error)
			}
		}
		restore = null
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
