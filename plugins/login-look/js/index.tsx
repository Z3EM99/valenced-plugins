import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { React, ReactNative } from '@valenced/react'
import { insteadJSX } from '@valenced/react/jsx-runtime'
import { VERSION, WELCOME_PATH } from './config'
import { log, noteError } from './log'
import { findTargets, go } from './nav'
import { LookScreen } from './screen'
import SettingsComponent from './settings'
import { DefaultSettings, readSettings } from './store'
import { themeById } from './themes'
import type { Settings } from './store'

/**
 * Login Look: the sign-in screen, drawn by this plugin.
 *
 * Discord's screen is wrapped, never replaced blindly. The plugin takes over
 * only when it has found Discord's own Log In and Register screens in the
 * navigator; without them it steps aside and lets Discord draw its screen
 * exactly as it always did, so a missing name can never leave someone stuck.
 */

let storage: any = null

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

	start({ cleanup, jsonStorage, logger }) {
		storage = jsonStorage
		const say = (message: string) => {
			try {
				logger.log(message)
			} catch {
				// The loader's logger is a convenience, never a requirement.
			}
			log(message)
		}

		say(`Login Look ${VERSION} start called`)
		say('waiting for the sign-in screen module; it only loads once that screen is shown')
		let patched = false
		let saidWhy = false

		// If the module never arrives, say so out loud rather than leaving a log
		// that looks like the plugin did nothing.
		setTimeout(() => {
			if (patched) return
			say(
				'the sign-in screen module has not loaded after 8s. That module only loads while the sign-in screen is showing, so this is expected while you are signed in and is not a fault',
			)
		}, 8000)

		try {
			cleanup(
				getModuleWithImportedPath(WELCOME_PATH, (found: any) => {
					if (patched) return
					try {
						if (typeof insteadJSX !== 'function') {
							say('this build has no JSX patcher')
							return
						}

						// Every function the module hands out is a candidate. Discord may draw the
						// screen through `default`, through a named export, or through the module
						// object read at render time, and patching one name is how a plugin ends
						// up watching a component nobody draws: the patch is in place, the screen
						// stays Discord's, and nothing throws.
						const candidates: Array<{ name: string; fn: any }> = []
						const consider = (name: string, fn: any) => {
							if (typeof fn !== 'function') return
							if ((fn as any).prototype?.isReactComponent) return
							if (name !== 'module' && name !== 'default' && !/^[A-Z]/.test(name)) return
							if (candidates.some(entry => entry.fn === fn)) return
							candidates.push({ name, fn })
						}
						if (typeof found === 'function') consider('module', found)
						if (found && typeof found === 'object') {
							for (const key of Object.keys(found)) consider(key, (found as any)[key])
						}
						if (!candidates.length) {
							say('the welcome module held no component')
							return
						}

						// Counts draws through the patch, so a patch that never fires can be
						// reported instead of leaving an unthemed screen and a silent log.
						let drawn = 0
						const undos: Array<() => boolean> = []

						for (const { name, fn } of candidates) {
							const Wrapped = (props: any) => {
								// Our own hooks first: Discord's screen is called by hand below, and
								// its hooks must not come before ours or the order shifts under us.
								const saidOnce = React.useRef(false)
								const [handedBack, setHandedBack] = React.useState(false)
								drawn += 1

								let tree: any = null
								try {
									tree = fn(props)
								} catch (error) {
									noteError('drawing Discord screen', error)
								}

								try {
									const settings = currentSettings()
									const { targets, names } = findTargets(props?.navigation)
									// No screen has to be named for the plugin to stand in. His
									// build names nothing at all, and requiring the two names was
									// silently handing his screen back to Discord. The names are
									// only needed for what a tap opens.
									const named = Boolean(targets.login || targets.register)

									if (!saidOnce.current) {
										saidOnce.current = true
										say(`sign-in screen drawn through ${name}; navigation ${props?.navigation ? 'present' : 'missing'}`)
										say(`screens it names: ${names.length ? names.join(', ') : '(none)'}`)
										say(`sign-in screens: login ${targets.login ?? 'not found'}, register ${targets.register ?? 'not found'}`)
										say(`standing in: ${settings.standIn ? 'on' : 'off'}, theme ${settings.theme}`)
										say(`standing in with the plugin screen${named ? '' : '; no sign-in screens are named, so a tap falls back to the Discord screen'}`)
									}

									if (!settings.standIn || handedBack) {
										if (!saidWhy) {
											saidWhy = true
											say(
												handedBack
													? 'handed the screen back to Discord'
													: settings.standIn
														? `standing aside: sign-in screens not found in [${names.join(',')}]`
														: 'standing aside: the plugin screen is switched off',
												)
										}
										return React.createElement(ReactNative.View, { style: { flex: 1 } }, tree)
									}

									/**
									 * A tap that opens nothing would leave the sign-in screen with two
									 * dead buttons, so every tap arms a check: if the screen has not
									 * moved on shortly after, Discord's own screen comes back.
									 */
									/**
									 * A tap has to open something. The name Discord uses for the
									 * screen is tried first; when the navigator names nothing, the
									 * usual names are tried one by one, each checked by whether the
									 * stack actually moved. If none of them moves, Discord's own
									 * screen comes back rather than leaving a dead button.
									 */
									const guesses: Record<string, string[]> = {
										login: ['Login', 'LogIn', 'Log In', 'SignIn', 'Sign In'],
										register: ['Register', 'SignUp', 'Sign Up', 'CreateAccount'],
									}
									const attempt = (kind: 'login' | 'register', list: string[], at: number) => {
										if (at >= list.length) {
											setHandedBack(true)
											return
										}
										const before = snapshot(props.navigation)
										if (!go(props.navigation, list[at])) {
											attempt(kind, list, at + 1)
											return
										}
										setTimeout(() => {
											const after = snapshot(props.navigation)
											if (after === before) attempt(kind, list, at + 1)
										}, 800)
									}
									const press = (kind: 'login' | 'register', target: string | undefined) => {
										const list = [target, ...guesses[kind]].filter((name): name is string => Boolean(name))
										attempt(kind, list, 0)
									}

									return React.createElement(LookScreen, {
										theme: themeById(settings.theme),
										settings,
										onLogin: () => press('login', targets.login),
										onRegister: () => press('register', targets.register),
									})
								} catch (error) {
									// Our screen failing must never cost him Discord's own screen.
									noteError('drawing the plugin screen', error)
									return React.createElement(ReactNative.View, { style: { flex: 1 } }, tree)
								}
							}

							try {
								undos.push(insteadJSX(fn, ([, props, key]: any[], jsx: any) => jsx(Wrapped, props ?? {}, key)))
							} catch (error) {
								noteError(`patching ${name}`, error)
							}

							// And the module's own export is swapped, so a screen read from the
							// module object at render time is the wrapped one as well.
							if (found && typeof found === 'object' && (found as any)[name] === fn) {
								try {
									;(found as any)[name] = Wrapped
								} catch {
									// A frozen module: the JSX patch is the way in.
								}
							}
						}

						patched = true
						cleanup(() => {
							for (const undo of undos) {
								try {
									undo?.()
								} catch {
									// Nothing left to undo.
								}
							}
						})
						say(`watching the sign-in screen: patched ${candidates.map(c => c.name).join(', ')}`)

						// A patch that never fires is the one failure that looks like nothing at
						// all: the screen stays Discord's and no error is raised. Say it plainly.
						setTimeout(() => {
							if (drawn > 0) return
							say(`the patch is in place on [${candidates.map(c => c.name).join(',')}] but nothing has drawn through it yet`)
						}, 2500)
					} catch (error) {
						noteError('patch', error)
					}
				}),
			)
		} catch (error) {
			noteError('start', error)
		}
	},

	SettingsComponent,
})
