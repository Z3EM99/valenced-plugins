/*
 * Part of Role Probe, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The settings page: the row that runs the probe, and Copy log under it. Nothing
 * else - the plugin writes to the log and changes nothing.
 */

import { Pressable, React, ScrollView, Text, View, styles } from './runtime'
import { copyLog } from './log'
import { roleProbe } from './probe'

const C = {
	page: '#000000',
	card: '#16171A',
	text: '#F2F3F5',
}

export default function SettingsComponent() {
	return React.createElement(
		ScrollView,
		{ style: st.page, contentContainerStyle: st.pageContent },
		React.createElement(Text, { style: st.title }, 'Role Probe'),
		React.createElement(
			Pressable,
			{ style: st.row, onPress: roleProbe },
			React.createElement(Text, { style: st.label }, 'Role probe'),
		),
		React.createElement(
			Pressable,
			{ style: st.row, onPress: copyLog },
			React.createElement(Text, { style: st.label }, 'Copy log'),
		),
	)
}

const st = styles({
	page: { flex: 1, backgroundColor: C.page },
	pageContent: { paddingHorizontal: 16, paddingBottom: 40 },
	title: { color: C.text, fontSize: 22, fontWeight: '700', marginTop: 8, marginBottom: 10 },
	row: {
		backgroundColor: C.card,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 14,
		marginTop: 14,
	},
	label: { color: C.text, fontSize: 15 },
})
