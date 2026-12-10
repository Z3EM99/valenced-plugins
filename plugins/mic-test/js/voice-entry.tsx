import { instead } from '@valenced/patcher'
import {
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItem,
} from '@valenced/discord/modules/settings'
import {
	lookupModuleWithImportedPath,
	waitForModuleWithImportedPath,
} from '@valenced/discord/utils/modules/finders'
import { cloneElement } from 'react'
import { MicTestRouteScreen } from './settings'
import type { SettingsItem } from '@valenced/discord/modules/settings'

/** The row in Discord's settings table. Namespaced, because plugins share that table. */
const ITEM_KEY = 'com.z3em99.mic-test:voice'
/** The route the row opens. */
const ROUTE = 'com.z3em99.mic-test:voice-screen'
/** Discord's own Voice settings screen, looked up by the path the app imports it from. */
const VOICE_SCREEN = 'modules/user_settings/voice/native/SettingsVoiceScreen.tsx'
/** The header the row sits under inside that screen. */
const SECTION_LABEL = 'Mic Test'

/** What the plugin's start context hands out for tearing registrations down. */
type Cleanup = (fns: any) => void

let registered = false
let patched = false
/** The settings node our row was last added to, and the copy that carries it. */
let lastNode: any = null
let lastPatched: any = null

/**
 * Adds a Mic Test row to Discord's own Voice settings screen, so the test sits
 * with the microphone settings it is meant to check. The row opens the same
 * screen the plugin's own settings page shows.
 */
export function addVoiceSettingsEntry(
	cleanup: Cleanup,
	say: (message: string) => void,
) {
	try {
		cleanup(
			onSettingsModulesLoaded(() => {
				registerRow(cleanup, say)
				patchVoiceScreen(cleanup, say)
			}),
		)
	} catch (error) {
		say(`Mic Test could not reach Discord's settings: ${String(error)}`)
	}
}

function registerRow(
	cleanup: Cleanup,
	say: (message: string) => void,
) {
	if (registered) return
	try {
		cleanup(registerSettingsItem(ITEM_KEY, row()))
		registered = true
		refreshSettings()
		say('Mic Test added its row to Settings > Voice')
	} catch (error) {
		say(`Mic Test could not register the Voice row: ${String(error)}`)
	}
}

function row(): SettingsItem {
	return {
		parent: null,
		type: 'route',
		IconComponent: RowIcon,
		useTitle: () => 'Mic Test',
		useDescription: () => 'Hear yourself and tune the microphone',
		screen: {
			route: ROUTE,
			getComponent: () => MicTestRouteScreen,
		},
	}
}

/** The microphone icon, resolved when the row draws: not every stage has components. */
function RowIcon() {
	try {
		const TableRowAssetIcon = (valenced as any).components?.TableRowAssetIcon
		if (TableRowAssetIcon == null) return null
		return <TableRowAssetIcon name="MicrophoneIcon" />
	} catch {
		return null
	}
}

function patchVoiceScreen(
	cleanup: Cleanup,
	say: (message: string) => void,
) {
	if (patched) return
	try {
		const found = lookupModuleWithImportedPath<any>(VOICE_SCREEN)
		const exports = Array.isArray(found) ? found[0] : undefined
		if (exports != null) {
			applyPatch(exports, say)
			return
		}
	} catch {
		// Not loaded yet, which is the normal case at startup: wait for it below.
	}
	try {
		cleanup(
			waitForModuleWithImportedPath<any>(VOICE_SCREEN, exports =>
				applyPatch(exports, say),
			),
		)
	} catch (error) {
		say(`Mic Test could not watch for the Voice screen: ${String(error)}`)
	}
}

function applyPatch(exports: any, say: (message: string) => void) {
	if (patched) return
	if (exports == null || typeof exports.default !== 'function') {
		say('Mic Test found the Voice screen but it had no component to patch')
		return
	}
	try {
		// The hook runs in place of Discord's component: the original draws the
		// screen, and the row is added to the copy of the settings it returns.
		instead(exports, 'default', function (this: unknown, args: unknown[], original: any) {
			const element = Reflect.apply(original, this, args)
			try {
				return withRow(element)
			} catch {
				return element
			}
		})
		patched = true
		say('Mic Test is in the Voice settings screen')
	} catch (error) {
		say(`Mic Test could not patch the Voice screen: ${String(error)}`)
	}
}

/**
 * The Voice screen draws its sections from a node it builds once, so the row is
 * added to a copy of that node and the copy is kept for as long as the original
 * lives. Nothing is written back into Discord's own object.
 */
function withRow(element: any) {
	if (element == null || typeof element !== 'object') return element
	const props = element.props
	if (props == null) return element

	for (const key in props) {
		const node = props[key]
		const sections = node?.sections
		if (!Array.isArray(sections)) continue

		if (lastNode === node && lastPatched != null) {
			return cloneElement(element, { [key]: lastPatched })
		}

		const next = sections
			.filter((section: any) => section != null)
			.map((section: any) => ({
				...section,
				settings: Array.isArray(section.settings) ? [...section.settings] : [],
			}))

		const listed = next.some((section: any) =>
			section.settings.includes(ITEM_KEY),
		)
		if (!listed) next.push({ label: SECTION_LABEL, settings: [ITEM_KEY] })

		lastNode = node
		lastPatched = { ...node, sections: next }
		return cloneElement(element, { [key]: lastPatched })
	}

	return element
}
