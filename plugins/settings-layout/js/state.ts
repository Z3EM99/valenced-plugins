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
