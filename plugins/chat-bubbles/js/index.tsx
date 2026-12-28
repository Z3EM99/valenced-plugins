import { log, noteError } from './log'
import { canSend, clearUnread, flushPendingSend, pushChatToNative, resolveSendPath, startCall } from './chat'
import { closePanel, getState, setAppState, setOptions, setSendAvailable, takeCallRequest, takeHideRequest } from './native'
import { AppState } from 'react-native'
import Settings from './settings'
import { settings, update } from './store'

/**
 * Floating Bubbles.
 *
 * The native half owns the two system windows; this half keeps it fed: which DM the bubble stands
 * for, that chat's avatar and recent messages, the unread count, and the reply typed in the panel.
 * It polls rather than pushes because the panel lives in native code and the script cannot be called
 * from there, and the poll is cheap: two bridge calls every few seconds.
 */

const CHAT_POLL_MS = 3000
const SEND_POLL_MS = 800

export default plugin({
	start({ cleanup }) {
		log('plugin started')
		// Discord's own AppState: "active" while Discord is in front, "background" when it is not.
		const sendAppState = (state: string | null | undefined) => {
			const value = typeof state === 'string' && state.length > 0 ? state : 'unknown'
			setAppState(value).catch((error) => noteError('telling the native half the app state', error))
		}
		try {
			sendAppState(AppState.currentState)
			AppState.addEventListener('change', sendAppState)
		} catch (error) {
			noteError('watching the app state', error)
		}

		// The finders only answer during start, so the send path is looked up here and kept.
		resolveSendPath()
		setSendAvailable(canSend()).catch((error) => noteError('telling the panel about sending', error))

		let stopped = false
		let lastPanel = false

		const applyOptions = async () => {
			try {
				const current = settings()
				await setOptions({
					sizeDp: current.sizeDp,
					badge: current.badge,
					opacity: current.opacity,
					onlyUnread: current.onlyUnread,
					hideUntilMessage: current.hideUntilMessage,
					ringOn: current.ringOn,
					ringColor: current.ringColor,
					ringAlpha: current.ringOpacity,
				})
			} catch (error) {
				noteError('applying the options', error)
			}
		}

		const chatTick = async () => {
			if (stopped) return
			try {
				await pushChatToNative()
				const state = await getState()
				const hide = await takeHideRequest()
				if (hide === 'off') {
					// The Hide setting says a hide means off, so the switch on the settings page follows.
					update({ bubble: false })
					log('hidden from the panel; the switch in settings is now off')
				} else if (hide === 'temporary') {
					log('hidden from the panel until a new message')
				}
				if (state.panel && !lastPanel) {
					clearUnread()
					log('panel opened')
				}
				lastPanel = state.panel
			} catch (error) {
				noteError('chat tick', error)
			}
		}

		const sendTick = async () => {
			if (stopped) return
			try {
				await flushPendingSend()
				if (await takeCallRequest()) startCall()
				if (!settings().stayOpen) {
					const state = await getState()
					if (state.panel) await closePanelAfterSend()
				}
			} catch (error) {
				noteError('send tick', error)
			}
		}

		const closePanelAfterSend = async () => {
			try {
				await closePanel()
				log('panel closed after the reply')
			} catch (error) {
				noteError('closing the panel', error)
			}
		}

		void applyOptions()
		void chatTick()

		const chatTimer = setInterval(() => void chatTick(), CHAT_POLL_MS)
		const sendTimer = setInterval(() => void sendTick(), SEND_POLL_MS)

		cleanup(() => {
			stopped = true
			clearInterval(chatTimer)
			clearInterval(sendTimer)
			log('plugin stopped')
		})
	},

	SettingsComponent({ api }: any) {
		return <Settings api={api} />
	},
})
