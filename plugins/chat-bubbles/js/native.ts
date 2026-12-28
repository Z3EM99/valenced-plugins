import { callNativeMethod } from '@valenced/modules/native'

export const ID = 'com.z3em99.chat-bubbles'

export interface Snapshot {
	enabled: boolean
	window: boolean
	panel: boolean
	permission: boolean
	package: string
	usage?: boolean
	type: number
	unread: number
	channel: string
	channelId: string
	sizeDp: number
	badge: boolean
	error: string | null
}

/**
 * Valenced answers plugin calls inside a `{ result }` or `{ error }` envelope, so the
 * inner object is peeled off here and a refusal is turned into a thrown error.
 */
function unwrap(value: any): any {
	if (value && typeof value === 'object') {
		const inner = value as any
		if (inner.error) {
			const payload = inner.error
			const error: any = new Error(
				payload?.message ?? payload?.code ?? 'the plugin system refused the call',
			)
			error.code = payload?.code
			throw error
		}
		if ('result' in inner) return inner.result
	}
	return value
}

export async function call<T>(method: string, args: unknown[] = []): Promise<T> {
	// The bridge only accepts a List of arguments: a bare value is rejected outright.
	if (!Array.isArray(args)) {
		throw new Error(`native arguments for ${method} must be an array`)
	}
	return unwrap(await (callNativeMethod as any)(`${ID}.${method}`, args)) as T
}

export const getState = (): Promise<Snapshot> => call<Snapshot>('state')
export const setEnabled = (on: boolean): Promise<Snapshot> => call<Snapshot>('setEnabled', [on])
export const openOverlaySettings = (): Promise<null> => call<null>('openOverlaySettings')
export const getLog = (): Promise<string> => call<string>('log')
export const clearLog = (): Promise<null> => call<null>('clearLog')
export const pushChat = (payload: string): Promise<Snapshot> => call<Snapshot>('pushChat', [payload])
export const takeSend = (): Promise<string | null> => call<string | null>('takeSend')
export const setOptions = (options: Record<string, unknown>): Promise<Snapshot> =>
	call<Snapshot>('setOptions', [JSON.stringify(options)])
export const closePanel = (): Promise<null> => call<null>('closePanel')
export const takeHideRequest = (): Promise<string | null> =>
	call<string | null>('takeHideRequest')

/** Tells the native half whether this settings page is on screen, so the bubble stays for the preview. */
export const setSettingsOpen = (open: boolean): Promise<null> =>
	call<null>('setSettingsOpen', [open])

/** Tells the native half whether a reply has any route on this build, so the panel can say so. */
export const setSendAvailable = (available: boolean): Promise<null> =>
	call<null>('setSendAvailable', [available])

/** True once when the panel's call button was pressed. */
export const takeCallRequest = (): Promise<boolean> => call<boolean>('takeCallRequest')

/** Opens the system Usage access screen, which the front-app check needs. */
export const openUsageSettings = (): Promise<null> => call<null>('openUsageSettings')

/** The app's own state, from React Native: active when Discord is in front, background when not. */
export const setAppState = (state: string): Promise<null> => call<null>('setAppState', [state])
