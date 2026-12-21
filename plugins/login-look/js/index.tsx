import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { React, ReactNative } from '@valenced/react'
import { insteadJSX } from '@valenced/react/jsx-runtime'
import { VERSION, WELCOME_PATH } from './config'
import { log, noteError } from './log'
import { findTargets, go } from './nav'
import { Probe } from './probe'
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
						const Screen =
							typeof found === 'function' ? found : (found?.default ?? found?.Welcome)

						if (typeof Screen !== 'function') {
							say('the welcome module held no component')
							return
						}
						if ((Screen as any).prototype?.isReactComponent) {
							say('the welcome screen is a class component; left alone')
							return
						}
						if (typeof insteadJSX !== 'function') {
							say('this build has no JSX patcher')
							return
						}

						const Wrapped = (props: any) => {
							const saidOnce = React.useRef(false)
							let tree: any = null
							try {
								tree = Screen(props)
							} catch (error) {
								noteError('drawing Discord screen', error)
							}

							const [handedBack, setHandedBack] = React.useState(false)
							const settings = currentSettings()
							const { targets, names } = findTargets(props?.navigation)
							const ready = Boolean(targets.login && targets.register)

							if (!saidOnce.current) {
								saidOnce.current = true
								say(`sign-in screen drawn; navigation ${props?.navigation ? 'present' : 'missing'}`)
								say(`screens it names: ${names.length ? names.join(', ') : '(none)'}`)
								say(
									`sign-in screens: login ${targets.login ?? 'not found'}, register ${targets.register ?? 'not found'}`,
								)
								say(
									ready
										? 'standing in with the plugin screen'
										: 'standing aside; Discord draws its own screen',
								)
							}

							if (!settings.standIn || !ready || handedBack) {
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
								return React.createElement(
									ReactNative.View,
									{ style: { flex: 1 } },
									tree,
									React.createElement(Probe, {
										key: 'login-look-probe',
										nav: props?.navigation,
										names,
										targets,
									}),
								)
							}

							/**
							 * A tap that opens nothing would leave the sign-in screen with two
							 * dead buttons, so every tap arms a check: if the screen has not
							 * moved on shortly after, Discord's own screen comes back, pills and
							 * all. That is the way out that does not need a working button.
							 */
							const press = (name: string | undefined) => {
								const opened = go(props.navigation, name)
								if (!opened) {
									setHandedBack(true)
									return
								}
								const before = snapshot(props.navigation)
								setTimeout(() => {
									const after = snapshot(props.navigation)
									if (after === before) setHandedBack(true)
								}, 1500)
							}

							return React.createElement(LookScreen, {
								theme: themeById(settings.theme),
								settings,
								onLogin: () => press(targets.login),
								onRegister: () => press(targets.register),
							})
						}

						const unpatch = insteadJSX(Screen, ([, props, key]: any[], jsx: any) =>
							jsx(Wrapped, props ?? {}, key),
						)

						patched = true
						cleanup(() => unpatch?.())
						say('watching the sign-in screen')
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
