/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The reload guard: while this plugin runs, the app's "a plugin changed, reload to apply it"
 * prompt is not shown. Instead of asking, the app is reloaded right away, which is the same
 * thing the app's own Reload row does - so the change still lands, it just lands without a
 * question first.
 *
 * What is patched is one plain function on one plain object - openAlert - not a React component,
 * not a screen, and not anything in the settings config. Every prompt is read first and passed
 * straight through to the app unless it is the app's own plugin-change prompt, so every other
 * dialog in the app is untouched. Anything that goes wrong is caught and the prompt is shown as
 * the app meant it to be.
 */
import { AlertActionCreators, ToastActionCreators } from '@valenced/discord/actions'
import { reload } from './api'
import { makeLive, pendingReloadIds } from './late'
import { live } from './live'
import { log, noteError } from './log'
import { settings } from './store'

type Any = Record<string, any>

/**
 * The one prompt this guard takes: the app's own "a plugin changed, reload to apply it" dialog.
 * It is recognised by its key, or by the words in its body. Every other reload prompt - another
 * plugin asking for its own reload, our test plugin's start and stop prompts - is left alone and
 * shows as its author meant it to.
 */
const APP_RELOAD_KEY = 'plugins-require-reload'
const APP_RELOAD_BODY = /require a reload to apply changes/i
/** The words on the toast, when the switch says this plugin must not reload by itself. */
const SKIPPED = 'Reload Skipped By Plugin Manager'
/**
 * How long the install gets to finish writing before the reload. The prompt is raised while the
 * new files are still being written, and a reload in the middle of that leaves a half-written
 * plugin behind.
 */
const RELOAD_DELAY_MS = 800

/** This plugin's own id: it is running already and must never be started again. */
const OWN_ID = 'com.z3em99.plugin-manager'

/** Reloads that are waiting for the install to settle, so a stop can call them off. */
const pending = new Set<ReturnType<typeof setTimeout>>()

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

/** Says, through the app's own toast, that a reload is needed and this plugin did not do it. */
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

/**
 * Reloads once the install has settled, or says so instead when the "Reload after updating"
 * switch is off. The switch is read when the timer fires, not when the prompt arrives, because
 * it can be changed in between.
 */
function reloadInsteadOfAsking(): void {
	try {
		const timer = setTimeout(() => {
			pending.delete(timer)
			try {
				if (!settings().reloadAfterUpdate) {
					log('guard: a reload is needed and the automatic reload is off, saying so')
					saySkipped()
					return
				}
				log('guard: reloading the app now')
				reload()
			} catch (error) {
				noteError('guard: reloading', error)
				saySkipped()
			}
		}, RELOAD_DELAY_MS)
		pending.add(timer)
	} catch (error) {
		noteError('guard: scheduling the reload', error)
		saySkipped()
	}
}

/**
 * Starts everything that is waiting for a reload, in place, instead of reloading.
 *
 * This is the path that matters when he installs from the app's own Browse Plugins page: our own
 * install code never runs there, but the app still raises its prompt, and the prompt is raised
 * only when a plugin is flagged for a reload. Those flagged plugins are exactly what has to start.
 * If any of them cannot be started here, the reload happens as before, and the log says why.
 */
function settleInPlace(): void {
	void (async () => {
		try {
			if (!settings().lateStart) {
				log('guard: starting plugins in place is off, so the app is reloaded')
				reloadInsteadOfAsking()
				return
			}
			const ids = pendingReloadIds().filter((id) => id !== OWN_ID)
			log(`guard: ${ids.length} plugin(s) are flagged for a reload`)
			if (!ids.length) {
				log('guard: nothing is flagged, so a reload is the only way')
				reloadInsteadOfAsking()
				return
			}
			const outcome = await makeLive(ids)
			if (outcome.late.length && !outcome.failed.length) {
				dismiss()
				log(`guard: started ${outcome.late.length} plugin(s) in place, no reload`)
				return
			}
			log(`guard: ${outcome.failed.length} of ${ids.length} could not start in place, reloading`)
			reloadInsteadOfAsking()
		} catch (error) {
			noteError('guard: starting the waiting plugins in place', error)
			reloadInsteadOfAsking()
		}
	})()
}

/** Takes the app's own reload prompt down. */
function dismiss(): void {
	try {
		const actions = live(AlertActionCreators) ?? (AlertActionCreators as Any)
		actions?.dismissAlert?.(APP_RELOAD_KEY)
	} catch (error) {
		noteError('guard: taking the prompt down', error)
	}
}

/** What is put back when the plugin stops. */
let restore: (() => void) | null = null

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
		for (const timer of pending) clearTimeout(timer)
		pending.clear()
		log('guard: reload prompts are the app\'s again')
	})

	const patchedFor = (target: Any) => {
		const original = target.openAlert
		const patched = (key: Any, element: Any) => {
			try {
				const props = (element as Any)?.props
				const title = textOf(props?.title)
				const body = `${textOf(props?.content)} ${textOf(props?.children)}`
				const fromApp = String(key) === APP_RELOAD_KEY || APP_RELOAD_BODY.test(body)
				if (fromApp) {
					log('guard: reload required, handling it without asking')
					settleInPlace()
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
		if (!same) undos.push(patchedFor(entry))
	} catch {
		// Expected: that entry is a lazy proxy and takes no property. The modules above are the
		// ones the app's own dialogs travel through, so this is not a failure worth a line.
		log('guard: the plugin-level entry is a lazy proxy, covered through the modules instead')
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
