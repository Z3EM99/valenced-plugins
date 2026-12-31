import { ToastActionCreators } from '@valenced/discord/actions'
import { Clipboard } from '@valenced/externals/react-native-clipboard'

const MAX_LINES = 200
const lines: string[] = []

export function log(line: string): void {
	const at = new Date().toISOString().slice(11, 19)
	lines.push(`${at} ${line}`)
	if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
}

export function noteError(where: string, error: unknown): void {
	const message =
		(error as { message?: string })?.message ?? String(error)
	log(`${where} failed: ${message}`)
}

function toast(text: string): void {
	try {
		ToastActionCreators.open('com.z3em99.sticker-size-test.toast', { text })
	} catch {
		// Nothing to show it with.
	}
}

/** Puts the native half's lines and this side's lines on the clipboard together. */
export function copyLog(nativeText: string): void {
	const own = lines.length > 0 ? lines.join('\n') : 'nothing logged yet'
	const text = `${nativeText}\n\n--- plugin script ---\n${own}`
	try {
		;(Clipboard as unknown as { setString(value: string): void }).setString(text)
		toast('Log copied')
	} catch {
		// Nothing to copy to.
	}
}
