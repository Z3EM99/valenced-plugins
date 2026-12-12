/**
 * A throwaway plugin, made only to watch Auto Update work.
 *
 * It draws one page that says which version is running. The version comes from
 * this plugin's own manifest, not from a constant, so it can only be right: if
 * the page says 1.0.1 then 1.0.1 is what the phone is running.
 */

import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	addSettingsItemToSection,
	onSettingsModulesLoaded,
	refreshSettings,
	registerSettingsItems,
} from '@valenced/discord/modules/settings'
import { formatVersion } from '@valenced/plugins/utils'
import { ScrollView, Text, View } from 'react-native'

const ROUTE = 'Auto Update Test'
const ITEM = 'AutoUpdateTest'
const SECTION = 'VALENCED'
const ANCHOR = 'ValencedThemes'

const C = {
	bg: '#202024',
	card: '#242429',
	line: '#323237',
	text: '#efeff1',
	muted: '#96979e',
	blue: '#798df9',
}

/** Filled in `start` from the manifest that is actually loaded. */
let running = ''

function TestScreen() {
	return (
		<View style={{ backgroundColor: C.bg, flex: 1 }}>
			<ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 24 }}>
				<View
					style={{
						alignItems: 'center',
						backgroundColor: C.card,
						borderRadius: 12,
						marginTop: 6,
						paddingVertical: 28,
					}}
				>
					<Text style={{ color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' }}>
						Running version
					</Text>
					<Text style={{ color: C.text, fontSize: 44, fontWeight: '700', marginTop: 6 }}>
						{running || '1.0.0'}
					</Text>
					<Text style={{ color: C.muted, fontSize: 12, marginTop: 6 }}>
						Auto Update Test
					</Text>
				</View>

				<View style={{ backgroundColor: C.card, borderRadius: 12, marginTop: 18, padding: 14 }}>
					<Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>
						What this is
					</Text>
					<Text style={{ color: C.muted, fontSize: 12, lineHeight: 17, marginTop: 4 }}>
						A throwaway plugin. It does nothing except show its own version, so you can
						tell whether Auto Update installed a newer one and reloaded. The number
						above is read from the manifest the phone loaded, so it cannot be stale.
					</Text>
				</View>

				<View style={{ backgroundColor: C.card, borderRadius: 12, marginTop: 10, padding: 14 }}>
					<Text style={{ color: C.muted, fontSize: 12, lineHeight: 17 }}>
						If this says 1.0.1 after a reload, the update and the reload both worked.
						If it still says 1.0.0 while Auto Update says 1.0.1 is waiting, the install
						worked and the reload did not.
					</Text>
				</View>
			</ScrollView>
		</View>
	)
}

function installSettingsRow(): () => void {
	let undo: () => void = () => {}
	const stop = onSettingsModulesLoaded(() => {
		undo = register()
	})
	return () => {
		stop()
		undo()
	}
}

function register(): () => void {
	const unregister = registerSettingsItems({
		[ITEM]: {
			parent: null,
			type: 'route' as const,
			IconComponent: () => <TableRowAssetIcon name="SettingsIcon" />,
			useTitle: () => 'Auto Update Test',
			screen: { route: ROUTE, getComponent: () => TestScreen },
		},
	})

	let remove: (() => void) | undefined
	let placed = false

	const place = () => {
		try {
			remove?.()
			remove = addSettingsItemToSection(SECTION, items => {
				if (items.includes(ANCHOR)) placed = true
				if (items.includes(ITEM)) return items
				const at = items.indexOf(ANCHOR)
				const next = [...items]
				next.splice(at < 0 ? next.length : at, 0, ITEM)
				return next
			})
		} catch {}

		try {
			refreshSettings()
		} catch {}
	}

	place()

	let tries = 0
	const timer = setInterval(() => {
		if (placed || ++tries > 20) clearInterval(timer)
		else place()
	}, 500)

	return () => {
		clearInterval(timer)
		remove?.()
		unregister()
		try {
			refreshSettings()
		} catch {}
	}
}

export default plugin({
	start({ cleanup, plugin }) {
		running = formatVersion(plugin.manifest.version)
		cleanup(installSettingsRow())
	},

	SettingsComponent() {
		return <TestScreen />
	},
})
