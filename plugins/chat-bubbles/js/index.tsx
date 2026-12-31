import { log, noteError } from './log'
import {
	canSend,
	clearUnread,
	flushPendingSend,
	pinChannel,
	pushChatToNative,
	pushDmsToNative,
	pushPickerTab,
	resolveSendPath,
	subscribeToMessages,
} from './chat'
import { bubbleOptions } from './look'
import {
	closePanel,
	getState,
	setEnabled,
	setOptions,
	setAppState,
	setSendAvailable,
	takeHideRequest,
	takePickedChannel,
} from './native'
import Settings from './settings'
import { AppState } from 'react-native'
import { DEFAULTS, bind, settings, update } from './store'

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

/**
 * The poll loops live out here, not inside start(), so a second start cannot leave the first set
 * running: two sets double every poll, three triple it, and the bridge then answers slower and
 * slower until the plugin looks dead. The count is logged so the next log shows it.
 */
let chatTimer: any = null
let sendTimer: any = null
let loops = 0

function stopLoops(): void {
	if (chatTimer) clearInterval(chatTimer)
	if (sendTimer) clearInterval(sendTimer)
	chatTimer = null
	sendTimer = null
}

/**
 * A throw out of start is a plugin the client disables and saves off until he turns it on by hand:
 * the client catches the throw, calls the plugin's disable(), and writes ENABLED out of the active
 * slot. So nothing here throws. Every lookup, every tick and every handler is guarded, and a start
 * that fails is tried again a few times while the client's own modules are still coming up.
 */
const START_TRIES = 5
const START_RETRY_MS = 1200

/** Runs something that may throw or reject, and lets neither escape. */
function guard(what: string, run: () => unknown): void {
	try {
		const result = run()
		if (result && typeof (result as Promise<unknown>).catch === 'function') {
			;(result as Promise<unknown>).catch((error) => noteError(what, error))
		}
	} catch (error) {
		noteError(what, error)
	}
}

function startOnce(options: any): void {
	const cleanup = typeof options?.cleanup === 'function' ? options.cleanup : () => {}
	// The store first, before anything reads a setting: without this the plugin ran on the defaults
	// until the settings page was opened, so every launch rebuilt the bubble from defaults and the
	// values he had saved were never read.
	const store = options?.jsonStorage ?? null
	try {
		bind(store)
	} catch (error) {
		noteError('binding the settings store', error)
	}
		// A start without a stop would stack another pair of timers on top of the old ones.
		if (chatTimer || sendTimer) {
			stopLoops()
			log('the previous poll loops were still running; they are stopped')
		}
		log('plugin started')
		// Discord's own AppState: "active" while Discord is in front, "background" when it is not.
		const sendAppState = (state: string | null | undefined) => {
			const value = typeof state === 'string' && state.length > 0 ? state : 'unknown'
			setAppState(value).catch((error) => noteError('telling the native half the app state', error))
		}
		// The listener is kept so a stop/start cycle does not stack another one on top of it.
		let appStateSubscription: { remove?: () => void } | null = null
		try {
			sendAppState(AppState.currentState)
			appStateSubscription = AppState.addEventListener('change', sendAppState) as unknown as {
				remove?: () => void
			}
		} catch (error) {
			noteError('watching the app state', error)
		}

		// The finders only answer during start, so the send path is looked up here and kept. Both of
		// these read client modules, so neither may throw out of start.
		guard('looking up the send path', () => resolveSendPath())
		guard('telling the panel about sending', () => setSendAvailable(canSend()))

		let stopped = false
		let lastPanel = false
		// The native half bumps this when the picker opens and its lists are empty or stale. The
		// lists are built on that ask only, and never on the chat poll: forty-five servers' worth of
		// emoji is far too much work to do every three seconds for a picker nobody has opened.
		let lastPickerRequest = 0
		let pickerInFlight = false
		// The ask is answered from both ticks, so the card fills within a second of opening rather
		// than waiting up to three for the chat tick.
		const answerPicker = (state: { pickerRequest?: number; pickerTab?: string }) => {
			const wanted = state.pickerRequest ?? 0
			if (wanted === lastPickerRequest || pickerInFlight) return
			lastPickerRequest = wanted
			pickerInFlight = true
			const tab = state.pickerTab === 'stickers' ? 'stickers' : 'emojis'
			void pushPickerTab(tab)
				.catch((error) => noteError('sending the picker its lists', error))
				.then(() => {
					pickerInFlight = false
				})
		}
		let ticks = 0
		let pickBridgeWarned = false

		// The whole look goes over at start, not only from the settings page: without it a panel
		// opened after a restart drew the shipped colours and never the background picture.
		const applyOptions = async () => {
			try {
				await setOptions(bubbleOptions(settings()))
			} catch (error) {
				noteError('applying the options', error)
			}
			// The switch lives here and nowhere else, so the native half is told what it is instead of
			// keeping a second copy that can drift away from this one.
			try {
				await setEnabled(settings().bubble !== false)
			} catch (error) {
				noteError('telling the native half the switch', error)
			}
		}

		const chatTick = async () => {
			if (stopped) return
			try {
				// A missing bridge method must never take the tick down with it: one line, then carry on.
				try {
					const picked = await takePickedChannel()
					if (picked) pinChannel(picked)
				} catch (error) {
					if (!pickBridgeWarned) {
						pickBridgeWarned = true
						log(
							`picking a conversation is not available on this build: ${String((error as Error)?.message ?? error)}`,
						)
					}
				}
				await pushChatToNative()
				ticks += 1
				if (ticks % 10 === 0) void pushDmsToNative()
				const state = await getState()
				answerPicker(state)
				const hide = await takeHideRequest()
				if (hide === 'off') {
					// The Hide setting says a hide means off, so the switch on the settings page follows.
					update({ bubble: false })
					await setEnabled(false).catch((error: unknown) =>
						noteError('telling the native half the switch is off', error),
					)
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
				// The state is small, and asking here is what makes a picker open fill in under a
				// second instead of waiting for the three second chat tick.
				const state = await getState()
				answerPicker(state)
				if (!settings().stayOpen && state.panel) await closePanelAfterSend()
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

		guard('applying the options', applyOptions)

		// The client may still be reading the file when start runs: it says so with loaded=false and
		// answers get() when the values are in. Until then the options above were the cached ones, so
		// they are applied once more when the real settings land.
		try {
			const pending = store as { loaded?: boolean; get?: () => unknown } | null
			if (pending && pending.loaded === false && typeof pending.get === 'function') {
				Promise.resolve(pending.get())
					.then(() => {
						log('storage: loaded after start, so the settings were sent again')
						return applyOptions()
					})
					.catch((error) => noteError('waiting for the stored settings', error))
			}
		} catch (error) {
			noteError('waiting for the stored settings', error)
		}
		guard('the first chat tick', chatTick)
		guard('the DM list', pushDmsToNative)

		// Discord's own message events: the count has to move while Discord is in the background,
		// where a timer is slowed down. The timer stays as the slow safety net underneath.
		let unsubscribeEvents: () => void = () => {}
		try {
			unsubscribeEvents = subscribeToMessages(() => guard('a message event', chatTick))
		} catch (error) {
			noteError('listening to message events', error)
		}

		chatTimer = setInterval(() => guard('chat tick', chatTick), CHAT_POLL_MS)
		sendTimer = setInterval(() => guard('send tick', sendTick), SEND_POLL_MS)
		loops += 1
		log(`poll loops running: ${loops} (chat every ${CHAT_POLL_MS}ms, send every ${SEND_POLL_MS}ms)`)

		cleanup(() =>
			guard('stopping', () => {
				stopped = true
				unsubscribeEvents()
				try {
					if (appStateSubscription?.remove) {
						appStateSubscription.remove()
					} else {
						// Older React Native builds answer with removeEventListener instead.
						;(AppState as unknown as { removeEventListener?: (type: string, handler: unknown) => void })
							.removeEventListener?.('change', sendAppState)
					}
				} catch (error) {
					noteError('letting go of the app state listener', error)
				}
				stopLoops()
				loops = Math.max(0, loops - 1)
				log(`plugin stopped; poll loops running: ${loops}`)
			}),
		)
}

export default plugin({
	// Declared here so the client creates the store and hands it to start(): without it the plugin
	// had nothing to read at launch and every restart began from the defaults.
	jsonStorage: { load: true, default: DEFAULTS },
	start(options: any) {
		let tries = START_TRIES
		const attempt = (): void => {
			try {
				startOnce(options)
			} catch (error) {
				noteError('starting', error)
				tries -= 1
				if (tries <= 0) {
					log('the plugin could not start; the next reload tries again')
					return
				}
				log(`starting again in ${START_RETRY_MS}ms (${tries} left)`)
				try {
					setTimeout(attempt, START_RETRY_MS)
				} catch (error) {
					noteError('scheduling another start', error)
				}
			}
		}
		attempt()
	},

	SettingsComponent({ api }: any) {
		return <Settings api={api} />
	},
})
