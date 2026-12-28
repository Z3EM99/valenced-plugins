/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The editor screen takes the whole screen: a black bar with a bare X on the
 * left to leave it, and the editor under it, with the dialogs it opens drawn
 * over the top.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { DialogHost } from './adapters/dialogs'
import { useEdgeInsets } from './adapters/insets'
import CustomProfileEditor from './ported/Editor'

export default function PortedEditorHost({ onClose }: { onClose: () => void }) {
	const insets = useEdgeInsets()
	return (
		<View style={s.root}>
			<View style={[s.header, { paddingTop: insets.top + 6 }]}>
				<Pressable
					style={s.close}
					onPress={onClose}
					accessibilityRole="button"
					accessibilityLabel="Close"
					hitSlop={12}
				>
					<Text style={s.closeMark}>X</Text>
				</Pressable>
				<Text style={s.title}>Custom Profile</Text>
			</View>
			<View style={s.body}>
				<CustomProfileEditor onClose={onClose} />
			</View>
			<DialogHost />
		</View>
	)
}

const s = StyleSheet.create({
	root: { flex: 1, backgroundColor: '#000000' },
	header: {
		backgroundColor: '#000000',
		paddingBottom: 8,
		paddingHorizontal: 8,
		flexDirection: 'row',
		alignItems: 'center',
	},
	close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
	title: {
		position: 'absolute',
		left: 0,
		right: 0,
		textAlign: 'center',
		color: '#f2f3f5',
		fontSize: 18,
		fontWeight: '600',
	},
	closeMark: { color: '#f2f3f5', fontSize: 20, fontWeight: '500' },
	body: { flex: 1, backgroundColor: '#000000' },
})
