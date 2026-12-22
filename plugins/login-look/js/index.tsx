import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { React, ReactNative } from '@valenced/react'
import { insteadJSX } from '@valenced/react/jsx-runtime'
import { VERSION, WELCOME_PATH } from './config'
import { log, noteError } from './log'
import { findTargets, go } from './nav'
import { LookScreen } from './screen'
import SettingsComponent from './settings'
import { DefaultScreenLook, DefaultSettings, readSettings } from './store'
import { onRedraw } from './redraw'
import { dressTree, linesIn } from './screens'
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
let lastWanted: 'login' | 'registerEmail' | 'registerPhone' = 'login'
let lastWordsSaid = ''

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
		// A start is a fresh session: nothing is past the welcome yet.
		pastWelcome = false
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
								const saidForm = React.useRef(false)
								const saidLines = React.useRef(false)
								const saidKey = React.useRef(false)
								const saidDrawn = React.useRef(false)
								const [handedBack, setHandedBack] = React.useState(false)
								// Redraw when the settings change: a piece he removed must be gone
								// from the screen he is looking at, not from the next one.
								const [, setTick] = React.useState(0)
								React.useEffect(() => onRedraw(() => setTick((n: number) => n + 1)), [])
								drawn += 1

								let tree: any = null
								try {
									tree = fn(props)
								} catch (error) {
									noteError('drawing Discord screen', error)
								}

								// Discord's own sign-in form is Discord's: no dressing, no backdrop,
								// no pieces, nothing of his drawn over it. That screen is what broke
								// his other plugin, and it stays untouched. The welcome screen is his.
								try {
									if (holdsInput(tree, (ReactNative as any).TextInput)) {
										return React.createElement(ReactNative.View, { style: { flex: 1 } }, tree)
									}
								} catch (error) {
									noteError('checking the screen for a form', error)
								}

								try {
									const settings = currentSettings()
									const { targets, names, source } = findTargets(props?.navigation)
									// No screen has to be named for the plugin to stand in. His
									// build names nothing at all, and requiring the two names was
									// silently handing his screen back to Discord. The names are
									// only needed for what a tap opens.
									const named = Boolean(targets.login || targets.register)

									if (!saidOnce.current) {
										saidOnce.current = true
										say(`sign-in screen drawn through ${name}; navigation ${props?.navigation ? 'present' : 'missing'}`)
										say(`screens it names: ${names.length ? names.join(', ') : '(none)'}`)
										say(
											`sign-in screens: login ${targets.login ?? 'not found'}, register ${targets.register ?? 'not found'}; names from ${source}: ${names.length ? names.join(', ') : '(none)'}`,
										)
										say(`standing in: ${settings.standIn ? 'on' : 'off'}, theme ${settings.theme}`)
										say(`standing in with the plugin screen${named ? '' : '; no sign-in screens are named, so a tap falls back to the Discord screen'}`)
									}

									const form = holdsInput(tree, (ReactNative as any).TextInput)
									// A form is Discord's only when it carries the sign-in words: his own
									// page can hold a field of its own, and treating that as the form
									// handed every later screen back to Discord for the session.
									const realForm = form && /password|email|phone|log\s*in|welcome back|forgot/i.test(textOf(tree))
									if (realForm) pastWelcome = true

									// Whether his screen stands in front of Discord's.
									const standingIn = settings.standIn && !handedBack && !realForm && !pastWelcome

									if (!standingIn && !saidWhy) {
										saidWhy = true
										say(
											handedBack
												? 'handed the screen back to Discord; the plugin stays out until it is started again'
												: form
													? 'the sign-in form is on screen; his look is drawn behind it'
													: pastWelcome
														? 'he is past the welcome screen; leaving Discord to draw it'
														: 'standing aside: the plugin screen is switched off',
										)
									}

									/**
									 * A tap has to open something. Discord's own button is tried
									 * first, then the usual screen names, each checked by whether
									 * the stack actually moved.
									 */
									const guesses: Record<string, string[]> = {
										login: ['Login', 'LogIn', 'Log In', 'SignIn', 'Sign In'],
										register: ['Register', 'SignUp', 'Sign Up', 'CreateAccount'],
									}
									const attempt = (kind: 'login' | 'register', list: string[], at: number) => {
										// Once he is past the welcome, a guess must never move him again.
										if (pastWelcome || at >= list.length) {
											say(`nothing opened for ${kind}; standing down for this session`)
											pastWelcome = true
											setHandedBack(true)
											return
										}
										const before = snapshot(props.navigation)
										if (!go(props.navigation, list[at])) {
											attempt(kind, list, at + 1)
											return
										}
										setTimeout(() => {
											if (pastWelcome) return
											const after = snapshot(props.navigation)
											if (after === before) attempt(kind, list, at + 1)
										}, 800)
									}
									const press = (kind: 'login' | 'registerEmail' | 'registerPhone', target: string | undefined) => {
										lastWanted = kind
										const wantedFor = kind === 'login' ? /log\s*in|login|sign\s*in/i : /register|sign\s*up|create\s*account/i
										const wanted = wantedFor
										const own = findPress(tree, wanted)
										say(`tapping ${kind}: ${own ? "found a button of Discord's to press" : "no button of Discord's in the tree"}`)
										if (own) {
											try {
												own()
												return
											} catch (error) {
												noteError(`pressing Discord's ${kind} button`, error)
											}
										}
										const list = [target, ...guesses[kind]].filter((name): name is string => Boolean(name))
										say(`screen names to try: ${list.join(', ') || '(none)'}`)
										attempt(kind, list, 0)
									}

									if (standingIn && !saidDrawn.current) {
										saidDrawn.current = true
										say(`plugin screen drawn: theme ${settings.theme}, ${Object.keys((settings.screens as any)?.login?.words ?? {}).length} lines, ${Object.keys((settings.screens as any)?.login?.buttons ?? {}).length} buttons`)
									}
									const pluginScreen = standingIn
										? React.createElement(LookScreen, {
												theme: themeById(settings.theme),
												settings,
												onLogin: () => press('login', targets.login),
												onRegister: () => press('register', targets.register),
											})
										: null

									/**
									 * One shape for every state, with Discord's own screen always in
									 * the same place. Swapping the tree in and out remounts it, and a
									 * remounted navigator drops him back to the app's first page
									 * while he is sitting on the sign-in form. So the tree is always
									 * drawn; his screen covers it when the plugin stands in, and his
									 * look sits behind it when the form is on show.
									 */
									// Which of his two screens this is, and the look he set for it.
									const words = textOf(tree)
									// Discord's register screen comes in two shapes. Which one is on
									// screen is decided by the words it draws: the phone shape asks
									// for a phone number, the email shape for an email.
									// The log-in words come first: Discord's own log-in screen carries a
									// "Create an account" link, and a register screen never carries
									// "forgot", "passkey" or "log in".
									const isLogin = /welcome back|forgot|passkey|log\s*in|password/i.test(words)
									const isRegister = !isLogin && /create an account|register|sign up|date of birth/i.test(words)
									// Only a screen that is clearly a register one is treated as one;
									// anything else is the Log In screen, which is the only screen he
									// dresses now. Getting this wrong reads an empty look and draws
									// his screen plain.
									const which: 'login' | 'registerEmail' | 'registerPhone' = isRegister ? 'registerEmail' : 'login'
									// What the plugin reads on the screen it is standing on, once, so a
									// plain screen can be explained from his own log.
									// Only when the screen is not his to dress: then the log says what
									// the plugin actually read, which is what we need to explain it.
									if (isRegister) {
										const seen = words.replace(/\s+/g, ' ').trim().slice(0, 160) || '(none)'
										if (seen !== lastWordsSaid) {
											lastWordsSaid = seen
											say(`words on this screen: ${seen}`)
										}
									}
									const look = (settings.screens as any)?.[which] ?? DefaultScreenLook
									// The key it read and what was under it, so one log line settles
									// whether his saved look is being found.
									if (!saidKey.current) {
										saidKey.current = true
										const saved = (settings.screens as any)?.[which] ?? null
										say(
											`look for ${which}: ${saved ? `${Object.keys(saved.words ?? {}).length} lines, ${Object.keys(saved.buttons ?? {}).length} buttons, theme ${saved.theme || '(none)'}` : 'nothing saved; using the default look'}; keys saved: ${Object.keys((settings.screens as any) ?? {}).join(', ') || '(none)'}`,
										)
									}
									// What the screen actually draws, once, so the log can name every
									// line there is to edit on his build.
									if (form && !saidLines.current) {
										saidLines.current = true
										try {
											const lines = linesIn(tree)
											say(`lines on the ${which} screen: ${lines.length ? lines.join(' | ') : '(none found)'}`)
										} catch (error) {
											noteError('reading the lines of the form', error)
										}
									}
									const dressed = form ? dressTree(tree, look) : tree
									const behind: any = {
										...settings,
										// Its own backdrop only: a screen with no picture and no
										// colour of its own shows the theme, never the welcome screen's.
										photo: look.photo ?? '',
										photoOpacity: look.photoOpacity ?? 100,
										photoBlur: look.photoBlur ?? 0,
										screenBg: look.bg ?? '',
										bgStrength: look.bgStrength ?? 100,
									}

									return React.createElement(
										ReactNative.View,
										{ style: { flex: 1 } },
										form && settings.standIn
											? React.createElement(
													ReactNative.View,
													{ style: StyleSheet.absoluteFillObject, pointerEvents: 'none', testID: 'login-look-backdrop' },
													React.createElement(LookScreen, {
														theme: themeById(look.theme || settings.theme),
														settings: backdropOnly(behind),
														onLogin: () => {},
														onRegister: () => {},
													}),
													look.tint ? React.createElement(ReactNative.View, { style: [StyleSheet.absoluteFillObject, { backgroundColor: look.tint, opacity: Math.max(0, Math.min(1, look.tintOpacity / 100)) }] }) : null,
												)
											: null,
										React.createElement(
											ReactNative.View,
											{ style: { flex: 1 }, pointerEvents: standingIn ? 'none' : 'auto', testID: form ? 'login-look-form' : undefined },
											dressed,
										),
										pluginScreen ? React.createElement(ReactNative.View, { style: StyleSheet.absoluteFillObject, testID: 'login-look-plugin' }, pluginScreen) : null,
										// His own pieces on this screen, over Discord's form: the same
										// drawing the preview shows, so what he placed is where he left it.
										form && Object.keys(look.layout ?? {}).length
											? React.createElement(
													ReactNative.View,
													{ style: StyleSheet.absoluteFillObject, pointerEvents: 'none', testID: 'login-look-pieces' },
													React.createElement(LookScreen, {
														theme: themeById(look.theme || settings.theme),
														settings: { ...settings, layout: look.layout },
														onLogin: () => {},
														onRegister: () => {},
														bare: true,
													}),
												)
											: null,
									)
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
