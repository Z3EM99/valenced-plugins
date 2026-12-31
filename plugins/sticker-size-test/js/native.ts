import { callNativeMethod } from '@valenced/modules/native'

export const ID = 'com.z3em99.sticker-size-test'

export interface Snapshot {
	enabled: boolean
	window: boolean
	panel: boolean
	permission: boolean
	package: string
	type: number
	unread: number
	channel: string
	channelId: string
	sizeDp: number
	badge: boolean
	error: string | null
	/** Bumped by the native half when the picker opens and wants fresh lists. */
	pickerRequest?: number
	/** The tab it wants: "emojis" or "stickers". A tab is only ever built when it is asked for. */
	pickerTab?: string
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

/**
 * The same call, but a bridge that refuses costs null instead of a throw.
 *
 * The settings page reads its state through this: a page that cannot reach the native half has to
 * draw from what is stored and carry on, not fail at mount.
 */
export async function tryCall<T>(method: string, args: unknown[] = []): Promise<T | null> {
	try {
		return await call<T>(method, args)
	} catch {
		return null
	}
}

/** The state, or null when the native half is not answering. */
export const getStateSafe = (): Promise<Snapshot | null> => tryCall<Snapshot>('state')
export const setEnabled = (on: boolean): Promise<Snapshot> => call<Snapshot>('setEnabled', [on])

/**
 * A picker tap, as the jar recorded it: the link to send, and what the real send would be.
 *
 * `{ link, real, sticker }` - `link` always works, `real` is the emoji markup, `sticker` is the
 * sticker id when a sticker was tapped. Read before `takeSend`, so a tap is never sent as text.
 */
export const setAppState = (state: string): Promise<null> => call<null>('setAppState', [state])

export const takeExpression = (): Promise<string | null> => call<string | null>('takeExpression', [])
export const openOverlaySettings = (): Promise<null> => call<null>('openOverlaySettings')

/**
 * What the permission button has to work with, as one line: the activity held, whether it is the one
 * in front, the package the app runs in, whether the permission is granted, and what each intent
 * answers. Logged before the button does anything, so a log that comes back with nothing opened says
 * where it stopped.
 */
export const permissionReport = (): Promise<string> => call<string>('permissionReport')

/** The same, or null: the page must draw without it. */
export const permissionReportSafe = (): Promise<string | null> => tryCall<string>('permissionReport')

/** Puts the bubble back on screen, whatever hid it. */
export const showBubble = (): Promise<Snapshot> => call<Snapshot>('showBubble')

/**
 * Opens the native colour wheel over the app, starting from this colour.
 *
 * `darkness` is where the slider starts: 50 everywhere, 0 for the text box's own colour.
 */
export const openColorWheel = (hex: string, label: string, darkness = 50): Promise<null> =>
	call<null>('openColorWheel', [hex, label, darkness])

/** The colour the finger let go on, once, or null while nothing has been picked. */
export const takeColor = (): Promise<string | null> => call<string | null>('takeColor')

/** Whether the wheel is still on screen, so a cancel ends the wait without a colour. */
export const colorWheelOpen = (): Promise<boolean> => call<boolean>('colorWheelOpen')

/** Where the slider was left when the last colour was taken, so a colour reopens there. */
export const takeColorDarkness = (): Promise<number | null> => call<number | null>('takeColorDarkness')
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

/** The app's own state, from React Native: active when Discord is in front, background when not. */

/** The DM list the panel draws, newest activity first. */
export const setDms = (json: string): Promise<unknown> => call('setDms', [json])

/** A line for the panel to show under the field, e.g. why a message did not go. */
export const setPanelNote = (text: string): Promise<null> => call<null>('setPanelNote', [text])

/** Puts a reply back in the panel's field when no send shape took it. */
export const restoreDraft = (text: string): Promise<null> => call<null>('restoreDraft', [text])

/** A conversation he picked from the panel's list, if he picked one since the last ask. */
export const takePickedChannel = (): Promise<string | null> => call<string | null>('takePickedChannel')
