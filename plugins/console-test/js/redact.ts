/*
 * Part of Console, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * Nothing that could act as a key leaves this plugin. An Authorization header,
 * a cookie, a token in a query string or a JSON body is cut to [redacted] on
 * the way into the buffer, so the screen, Copy log and the clipboard never hold
 * a live credential.
 */

export const REDACTED = '[redacted]'

/** Values that are a key on their own, wherever they appear. */
const PATTERNS: Array<[RegExp, string]> = [
	// A Discord bot token: three parts, the first one long.
	[/mfa\.[A-Za-z0-9_-]{20,}/g, REDACTED],
	[/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}/g, REDACTED],
	// Authorization: Bearer ... and the bare scheme form.
	[/\b(Bearer|Bot|Basic)\s+[A-Za-z0-9\-._~+/]{8,}=*/gi, `$1 ${REDACTED}`],
	// name=value in a URL or a header line.
	[/\b(authorization|access_token|refresh_token|token|api_key|apikey|client_secret|password|passwd|secret|session_id|cookie|set-cookie)(\s*[:=]\s*)("?)([^\s,;&"'}\]]{4,})/gi, `$1$2$3${REDACTED}`],
	// A JSON field with a key-shaped name.
	[/"(token|accessToken|refreshToken|password|secret|authorization|cookie|apiKey|sessionId)"\s*:\s*"[^"]*"/gi, `"$1":"${REDACTED}"`],
]

/** Every key-shaped value in a line, replaced. */
export function redact(text: string): string {
	if (!text) return text
	let out = text
	for (const [pattern, replacement] of PATTERNS) {
		try {
			out = out.replace(pattern, replacement)
		} catch {
			// A pattern that cannot run leaves the line as it was.
		}
	}
	return out
}

/** A header value, redacted when the header carries a key. */
export function headerValue(name: string, value: string): string {
	const lower = String(name).toLowerCase()
	if (
		lower === 'authorization' ||
		lower === 'cookie' ||
		lower === 'set-cookie' ||
		lower === 'proxy-authorization'
	) {
		return REDACTED
	}
	return redact(String(value))
}

/** A URL with its key-shaped query values cut. */
export function redactUrl(url: string): string {
	return redact(String(url))
}
