import { ToastActionCreators } from '@valenced/discord/actions'
import { Clipboard } from '@valenced/externals/react-native-clipboard'

const MAX_LINES = 200
/** The most the script's half of the log may hold, in characters, and the most one line may be. */
const MAX_CHARS = 24_000
const MAX_LINE = 400
const lines: string[] = []

export function log(line: string): void {
	const at = new Date().toISOString().slice(11, 19)
	// A line is cut and the buffer is held under a size: the line count alone said nothing about
	// how big the log was, and a log nobody can send is no use.
	const clean = line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)} ...` : line
	lines.push(`${at} ${clean}`)
	if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
	let held = lines.reduce((total, entry) => total + entry.length + 1, 0)
	while (held > MAX_CHARS && lines.length > 20) {
		held -= (lines.shift() as string).length + 1
	}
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
