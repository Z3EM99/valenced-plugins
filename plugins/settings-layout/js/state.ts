import type { Settings } from './layout'

/**
 * A tiny subscription so the patched Settings screen redraws when the stored
 * layout changes (a drag committed, an item removed, edit mode toggled).
 */
type Listener = () => void

const listeners = new Set<Listener>()

export function subscribe(listener: Listener): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function notify(): void {
	for (const listener of [...listeners]) {
		try {
			listener()
		} catch {}
	}
}

/**
 * The settings as they are right now. The plugin page and the patched row
 * builder both read this, so neither can act on a stale copy of the storage.
 */
let live: Settings | null = null

export function setLiveSettings(next: Settings): void {
	live = { ...next }
}

export function liveSettings(fallback: () => Settings): Settings {
	return live ?? fallback()
}

/**
 * Where the last error goes, so the plugin page can copy it in one tap. Set
 * once when the plugin starts; nothing else writes it.
 */
let errorSink: ((text: string) => void) | null = null

export function setErrorSink(sink: (text: string) => void): void {
	errorSink = sink
}

/** Keeps the text of an error the plugin or the app hit. Never throws. */
export function recordError(text: string): void {
	if (!errorSink || !text) return
	try {
		errorSink(text)
	} catch {}
}
