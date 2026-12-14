/**
 * A small ring buffer of what the plugin logged, so the settings screen can put
 * the recent lines on the clipboard in one tap. It lives in memory only: the
 * buffer starts empty again when the plugin starts.
 */
const MAX_LINES = 200
const lines: string[] = []

export function record(level: 'log' | 'warn', message: string) {
	try {
		const now = new Date()
		const stamp = now.toISOString().slice(11, 19)
		lines.push(`${stamp} ${level} ${message}`)
		if (lines.length > MAX_LINES) lines.shift()
	} catch {
		// Recording must never be the thing that breaks a log call.
	}
}

export function logLines(): string[] {
	return lines.slice(-40)
}

export function logText(): string {
	if (lines.length === 0) {
		return 'No Transparent Chat log lines yet. Open a chat once so the plugin starts.'
	}
	return lines.join('\n')
}

/** Copies the buffer to the clipboard. Returns null, or why it failed. */
export function copyLog(): string | null {
	try {
		// Read at copy time, not at module scope: the script is evaluated at the
		// preInit stage, and nothing here may run before the plugin starts.
		const clipboard = (valenced as any)?.externals?.ReactNativeClipboard?.Clipboard
		if (!clipboard?.setString) return 'This build of Discord has no clipboard the plugin can reach.'
		clipboard.setString(logText())
		return null
	} catch (error) {
		return String(error)
	}
}
