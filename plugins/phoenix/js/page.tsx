import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { useState } from 'react'
import { Linking, Modal, Pressable, Text, View } from 'react-native'
import { APK_URL, OPEN_LINK } from './config'
import { log, noteError, toast } from './log'

/**
 * What Discord's Settings > Phoenix page shows instead of its own call to
 * action: a row that gets the APK and a row that opens it.
 *
 * It is drawn with Discord's own settings components, so it follows whatever
 * theme the app is on.
 */

const { Stack, TableRow, TableRowGroup } = Design

async function open(url: string): Promise<boolean> {
	try {
		await Linking.openURL(url)
		return true
	} catch (error) {
		noteError('open', error)
		return false
	}
}

export default function PhoenixPage() {
	const [confirming, setConfirming] = useState(false)

	const download = async () => {
		if (!APK_URL) {
			log('download pressed with no APK link set')
			toast('The APK link is not set yet.')
			return
		}
		log(`download ${APK_URL}`)
		const ok = await open(APK_URL)
		toast(
			ok
				? 'Opening the download. Install it, then press Open Phoenix.'
				: 'That download link could not be opened.',
		)
	}

	const openPhoenix = async () => {
		setConfirming(false)
		log(`open ${OPEN_LINK}`)
		const ok = await open(OPEN_LINK)
		if (!ok) toast('Phoenix did not open. Install the APK first.')
	}

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="DownloadIcon" />}
						label="Download Phoenix"
						onPress={download}
						subLabel="Gets the patched Phoenix APK"
					/>
					<TableRow
						icon={<TableRowAssetIcon name="FireIcon" />}
						label="Open Phoenix"
						onPress={() => setConfirming(true)}
						subLabel="Runs Phoenix on this phone"
					/>
				</TableRowGroup>
			</Stack>

			<Modal
				animationType="fade"
				onRequestClose={() => setConfirming(false)}
				transparent
				visible={confirming}
			>
				<View
					style={{
						alignItems: 'center',
						backgroundColor: 'rgba(0,0,0,0.7)',
						flex: 1,
						justifyContent: 'center',
						padding: 24,
					}}
				>
					<View
						style={{
							backgroundColor: '#0a0a0c',
							borderColor: '#262629',
							borderRadius: 16,
							borderWidth: 1,
							padding: 20,
							width: '100%',
						}}
					>
						<Text style={{ color: '#f2f3f5', fontSize: 17, fontWeight: '600' }}>
							Phoenix has no plugins
						</Text>
						<Text
							style={{
								color: '#d4d5d8',
								fontSize: 14,
								lineHeight: 21,
								marginTop: 10,
							}}
						>
							Phoenix runs without Valenced, so none of your plugins, themes or
							settings will be there. Discord stays installed and you can come
							back to it any time.
						</Text>

						<View style={{ flexDirection: 'row', marginTop: 18 }}>
							<Pressable
								accessibilityLabel="Cancel"
								accessibilityRole="button"
								onPress={() => setConfirming(false)}
								style={({ pressed }: { pressed: boolean }) => ({
									alignItems: 'center',
									borderColor: '#262629',
									borderRadius: 10,
									borderWidth: 1,
									flex: 1,
									justifyContent: 'center',
									minHeight: 46,
									opacity: pressed ? 0.85 : 1,
								})}
							>
								<Text style={{ color: '#d4d5d8', fontSize: 15 }}>Cancel</Text>
							</Pressable>
							<View style={{ width: 10 }} />
							<Pressable
								accessibilityLabel="Open Phoenix anyway"
								accessibilityRole="button"
								onPress={openPhoenix}
								style={({ pressed }: { pressed: boolean }) => ({
									alignItems: 'center',
									backgroundColor: '#5865f2',
									borderRadius: 10,
									flex: 1,
									justifyContent: 'center',
									minHeight: 46,
									opacity: pressed ? 0.85 : 1,
								})}
							>
								<Text
									style={{
										color: '#ffffff',
										fontSize: 15,
										fontWeight: '600',
									}}
								>
									Open Phoenix
								</Text>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>
		</Page>
	)
}
