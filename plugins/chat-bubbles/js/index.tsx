import { log, noteError } from './log'
import { clearUnread, flushPendingSend, pushChatToNative } from './chat'
import { closePanel, getState, setOptions, takeHideRequest } from './native'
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
				if (await takeHideRequest()) {
					// The panel's Hide bubble button is the same switch as the one on the settings page.
					update({ bubble: false })
					log('hidden from the panel; the switch in settings is now off')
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
