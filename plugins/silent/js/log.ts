/** The last few things the plugin did, for the Copy log button. */
const MAX_LINES = 200
const lines: string[] = []

export function log(line: string): void {
	const at = new Date().toISOString().slice(11, 19)
	lines.push(`${at} ${line}`)
	if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
}

export function logText(): string {
	return lines.length > 0 ? lines.join('\n') : 'Silent: nothing logged yet.'
}

export function noteError(where: string, error: unknown): void {
	const message =
		(error as { body?: { message?: string }; message?: string })?.body
			?.message ??
		(error as { message?: string })?.message ??
		String(error)
	log(`${where} failed: ${message}`)
}
