import { AlertActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'
import { reloadApp } from '@valenced/modules/native/app'
import { React, ReactNative } from '@valenced/react'
import { requestRecovery } from './bridge'
import { ICONS } from './icons'
import { log, noteError, toast } from './log'
import { PluginsPanel } from './panel'

const { AlertModal, AlertActionButton, Text } = Design
const { View, Pressable, Image } = ReactNative

const RECOVERY_KEY = 'com.z3em99.login-buttons.recovery'

const S = {
	host: {
		position: 'absolute',
		flexDirection: 'row',
		alignItems: 'center',
		elevation: 6,
		zIndex: 10,
	},
	pill: {
		height: 30,
		paddingHorizontal: 12,
		borderRadius: 15,
		backgroundColor: 'rgba(255,255,255,0.08)',
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.06)',
		flexDirection: 'row',
		alignItems: 'center',
		marginLeft: 8,
	},
	glyph: { width: 15, height: 15, marginRight: 6 },
	label: { color: '#f2f3f5', fontSize: 13, fontWeight: '500' },
}

/** Screen insets, with a sane guess when the provider is not reachable. */
function useInsets(): { top: number; right: number } {
	try {
		const namespace = ReactNativeSafeAreaContext as any
		const hook =
			namespace?.useSafeAreaInsets ??
			namespace?.ReactNativeSafeAreaContext?.useSafeAreaInsets
		if (typeof hook === 'function') {
			const insets = hook()
			return { top: insets?.top ?? 0, right: insets?.right ?? 0 }
		}
	} catch {
		// Fall through to the guess below.
	}
	return { top: 24, right: 0 }
}

function Pill({
	label,
	icon,
	onPress,
}: {
	label: string
	icon: string
	onPress: () => void
}) {
	return (
		<Pressable onPress={onPress} hitSlop={8} style={S.pill}>
			<Image source={{ uri: icon }} style={S.glyph} />
			<Text style={S.label}>{label}</Text>
		</Pressable>
	)
}

/**
 * The two buttons on the sign-in screen, and the manager behind the first one.
 *
 * They sit over the welcome screen rather than inside its layout, so nothing
 * Discord draws is moved or replaced: if this fails, the buttons are missing
 * and the screen is exactly as it was.
 */
export function LoginPills({ hidden, pluginsPage }: { hidden: any; pluginsPage: any }) {
	const [panelOpen, setPanelOpen] = React.useState(false)
	const insets = useInsets()

	async function enterRecovery() {
		try {
			const route = requestRecovery(hidden)
			log(`recovery requested through the ${route} path`)
			reloadApp()
		} catch (error) {
			noteError('recovery', error)
			toast('Recovery Mode could not be started')
		}
	}

	function confirmRecovery() {
		try {
			// The alert store keeps a key once it has been opened, so the same key
			// opened twice is only shown once. Valenced's own alerts dismiss first
			// for that reason; without it the second tap does nothing.
			AlertActionCreators.dismissAlert(RECOVERY_KEY)
			AlertActionCreators.openAlert(
				RECOVERY_KEY,
				(
					<AlertModal
						title="Enter Recovery Mode?"
						content={
							<Text color="text-default">
								Valenced will restart with only its built-in plugins. Your
								plugins stay installed and come back on the next normal
								start.
							</Text>
						}
						actions={
							<>
								<AlertActionButton
									onPress={() => enterRecovery()}
									text="Enter Recovery"
									variant="destructive"
								/>
								<AlertActionButton text="Cancel" variant="secondary" />
							</>
						}
					/>
				) as any,
			)
		} catch (error) {
			noteError('confirmRecovery', error)
			toast('The confirmation could not be shown')
		}
	}

	return (
		<>
			<View
				style={[
					S.host,
					{ top: insets.top + 8, right: insets.right + 14 },
				]}
			>
				<Pill
					label="Plugins"
					icon={ICONS.puzzle}
					onPress={() => setPanelOpen(true)}
				/>
				<Pill label="Recovery" icon={ICONS.shield} onPress={confirmRecovery} />
			</View>
			<PluginsPanel
				visible={panelOpen}
				onClose={() => setPanelOpen(false)}
				hidden={hidden}
				pluginsPage={pluginsPage}
			/>
		</>
	)
}
