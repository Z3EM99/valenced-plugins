/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The tutorial: the connect flow as he recorded it, opened from one row and
 * played full screen, with the close within reach at the top and at the bottom.
 *
 * The picture travels inside the bundle as a data URI, so the sheet needs no
 * network and no file on the phone: it opens the same on a plane as on Wi-Fi.
 */
import { design, native, react } from './runtime'
import { TUTORIAL_GIF } from './tutorial-gif'

export default function Tutorial(props: { onClose: () => void }) {
	const React = react()
	const RN = native() ?? {}
	const Design = design() ?? {}
	const { Image, Modal, Pressable, Text, View } = RN
	const Button = Design.Button

	// Before the client's init phase these do not exist, and a sheet built from
	// nothing would take the settings page down with it. Drawing nothing is the
	// safe answer: the row simply does not open.
	if (!Modal || !Image || !View) return null

	const close = () => {
		try {
			props.onClose()
		} catch {
			// Already closed.
		}
	}

	// The sheet covers the status bar, so the title has to step below it itself.
	const top = Number(RN.StatusBar?.currentHeight ?? 24) + 10

	return (
		<Modal
			visible
			transparent={false}
			animationType="fade"
			statusBarTranslucent
			onRequestClose={close}
		>
			<View style={{ flex: 1, backgroundColor: '#000000' }}>
				<View
					style={{
						paddingTop: top,
						paddingBottom: 10,
						paddingHorizontal: 16,
						flexDirection: 'row',
						alignItems: 'center',
						justifyContent: 'space-between',
					}}
				>
					<Text style={{ color: '#f2f3f5', fontSize: 20, fontWeight: '600' }}>
						Tutorial
					</Text>
					<Pressable
						onPress={close}
						hitSlop={16}
						accessibilityRole="button"
						accessibilityLabel="Close the tutorial"
						style={{
							width: 36,
							height: 36,
							borderRadius: 18,
							alignItems: 'center',
							justifyContent: 'center',
							backgroundColor: '#2b2d31',
						}}
					>
						<Text style={{ color: '#f2f3f5', fontSize: 18 }}>✕</Text>
					</Pressable>
				</View>

				<View style={{ flex: 1, paddingHorizontal: 8 }}>
					<Image
						source={{ uri: TUTORIAL_GIF }}
						style={{ flex: 1, width: '100%' }}
						resizeMode="contain"
						accessibilityLabel="The VR Status connect flow"
					/>
				</View>

				<Text
					style={{
						color: '#b5bac1',
						fontSize: 14,
						lineHeight: 20,
						textAlign: 'center',
						paddingHorizontal: 24,
						paddingTop: 10,
					}}
				>
					Log in, copy the link from the address bar, paste it here and tap
					Connect.
				</Text>

				<View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 28 }}>
					{Button ? (
						<Button text="Close" size="md" variant="primary" onPress={close} />
					) : (
						<Pressable
							onPress={close}
							accessibilityRole="button"
							accessibilityLabel="Close the tutorial"
							style={{
								backgroundColor: '#f2f3f5',
								borderRadius: 12,
								paddingVertical: 14,
								alignItems: 'center',
							}}
						>
							<Text style={{ color: '#1e1f22', fontSize: 16, fontWeight: '600' }}>
								Close
							</Text>
						</Pressable>
					)}
				</View>
			</View>
		</Modal>
	)
}
