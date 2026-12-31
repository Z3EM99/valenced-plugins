/*
 * Part of Reload Test, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Asking for a reload, and doing it. The app's own reload call is tried first; the native
 * method the app's own Reload row ends up in is the second try. If neither can run, the
 * prompt says so and points at the app's own Reload App row.
 */
import { AlertActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { callNativeMethod } from '@valenced/modules/native'
import { reloadApp } from '@valenced/modules/native/app'
import { createElement, Fragment } from 'react'
import { log, noteError } from './log'

/** Where to go if the plugin's own reload does nothing. */
const MANUAL = 'If nothing happens, open Settings > Valenced and tap Reload App.'

/** The app's own reload, then the native call behind its Reload row. */
export function performReload(): boolean {
	try {
		reloadApp()
		log('reload: the app reload was called')
		return true
	} catch (error) {
		noteError('reload: app reload', error)
	}

	try {
		void (callNativeMethod as any)('valenced.app.reload', []).catch((error: unknown) =>
			noteError('reload: native reload', error),
		)
		log('reload: the native reload was called')
		return true
	} catch (error) {
		noteError('reload: native reload', error)
	}

	return false
}

/**
 * A prompt he cannot miss: what needs the reload, a Reload button that does it, and the
 * manual way out if the plugin cannot do it itself.
 */
export function askReload(reason: string): void {
	try {
		const { AlertModal, AlertActionButton, Text } = (Design ?? {}) as Record<string, any>
		if (!AlertModal || !AlertActionButton) {
			log(`prompt: no alert components on this build, so this is only logged: ${reason}`)
			return
		}

		const reload = createElement(AlertActionButton, {
			key: 'reload',
			text: 'Reload now',
			variant: 'primary',
			onPress: () => {
				log('prompt: Reload now was pressed')
				if (!performReload()) {
					log('prompt: the plugin cannot reload the app on this build')
					askReload(`The plugin cannot reload the app by itself. ${MANUAL}`)
				}
			},
		})
		const later = createElement(AlertActionButton, {
			key: 'later',
			text: 'Not now',
			variant: 'secondary',
		})

		AlertActionCreators.openAlert(
			'com.z3em99.reload-test.reload',
			createElement(AlertModal, {
				title: 'Reload required',
				content: createElement(
					Text,
					{ color: 'text-default' },
					`${reason}\n\n${MANUAL}`,
				),
				actions: createElement(Fragment, null, reload, later),
			}),
		)
		log(`prompt: shown - ${reason}`)
	} catch (error) {
		noteError('prompt', error)
	}
}
