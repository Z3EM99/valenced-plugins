/**
 * The mic test itself.
 *
 * Nothing here is a private Valenced API. It uses the same calls Discord makes
 * for its own voice features, and finds them the way every Valenced plugin
 * finds Discord's internals: by looking for the module that carries them.
 *
 * Two Discord pieces are involved: the media engine, which owns the microphone,
 * and the sound player, which plays a file back.
 */
import { PermissionsAndroid, Platform } from 'react-native'
import { Dispatcher } from '@valenced/discord/common/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'

/** Discord's name for the live microphone level event, in decibels. */
const VOICE_ACTIVITY = 'voiceactivity'
/** The level Discord treats as silence, in dB. */
const FLOOR_DB = -70

export type Recording = { uri: string; durationMs: number }

type Engine = {
	on(event: string, listener: (db: number) => void): void
	removeListener(event: string, listener: (db: number) => void): void
	startLocalAudioRecording(options: unknown): Promise<void>
	stopLocalAudioRecording(
		callback: (uri: string, durationMs: number) => void,
	): void
	setLoopback?(enabled: boolean, options: unknown): void
}

/** The first module whose exports carry `prop`. Discord keeps one of each. */
function findModule(prop: string): any {
	const found = lookupModule(withProps(prop) as any) as unknown as [
		any,
		number | undefined,
	]
	return found?.[1] === undefined ? undefined : found[0]
}

export function findEngine(): Engine {
	const store = findModule('getMediaEngine')
	if (store == null || typeof store.getMediaEngine !== 'function')
		throw new Error("Discord's voice engine was not found in this build.")
	const engine = store.getMediaEngine()
	if (engine == null || typeof engine.startLocalAudioRecording !== 'function')
		throw new Error('This Discord build cannot use the microphone.')
	return engine as Engine
}

/**
 * Discord's native voice engine, the object the JS media engine forwards
 * setLoopback to. The JS method exists on every build and quietly does nothing
 * when this one has no setLoopback, so this is the only honest check.
 */
export function findNativeEngine(): any {
	const found = findModule('getVoiceEngine')
	if (found == null || typeof found.getVoiceEngine !== 'function') return null
	try {
		return found.getVoiceEngine()
	} catch {
		return null
	}
}

/** Discord's own input and output volumes, as the app reports them. */
export function readVolumes(): { input: number | null; output: number | null } {
	const store = findModule('getMediaEngine')
	const read = (name: string) => {
		try {
			const value = store?.[name]
			return typeof value === 'function' ? Number(value.call(store)) : null
		} catch {
			return null
		}
	}
	return { input: read('getInputVolume'), output: read('getOutputVolume') }
}

export function findSoundPlayer(): any {
	const found = findModule('MobileAudioSound')
	const Sound = found?.MobileAudioSound
	if (typeof Sound !== 'function')
		throw new Error("Discord's sound player was not found in this build.")
	return Sound
}

/**
 * Discord asks for the microphone once for calls; if that was never granted,
 * ask the same way it does. A refusal is reported by the attempt itself.
 */
export async function hasMicPermission(): Promise<boolean> {
	if (Platform.OS !== 'android') return true
	try {
		const mic = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
		if (await PermissionsAndroid.check(mic)) return true
		const answer = await PermissionsAndroid.request(mic)
		return answer === PermissionsAndroid.RESULTS.GRANTED
	} catch {
		return true
	}
}

/** How Discord feeds its own capture settings into the engine. */
function captureOptions(store: any): Record<string, unknown> {
	const read = (name: string, fallback: unknown) => {
		try {
			const value = store?.[name]
			return typeof value === 'function' ? value.call(store) : fallback
		} catch {
			return fallback
		}
	}
	return {
		echoCancellation: read('getEchoCancellation', true),
		echoCancellationPreEcho: false,
		noiseSuppression: read('getNoiseSuppression', true),
		automaticGainControlConfig: { enabled: read('getAutomaticGainControl', true) },
		noiseCancellation: read('getNoiseCancellation', null),
	}
}

/** One live session: the microphone straight back out to the speaker. */
export class MonitorSession {
	private engine: Engine
	private listener: ((db: number) => void) | null = null

	constructor(engine: Engine) {
		this.engine = engine
	}

	/** False when this build has no loopback on the engine at all. */
	get supported(): boolean {
		return typeof this.engine.setLoopback === 'function'
	}

	start(onLevel: (level: number) => void): void {
		const store = findModule('getMediaEngine')
		this.listener = (db: number) => {
			const heard = typeof db === 'number' ? db : FLOOR_DB
			onLevel(Math.max(0, Math.min(1, (heard - FLOOR_DB) / -FLOOR_DB)))
		}
		try {
			this.engine.on(VOICE_ACTIVITY, this.listener)
		} catch {
			this.listener = null
		}
		// Discord's own settings path first, so loopback is set up with the
		// capture settings the store is using; the engine call is the fallback.
		if (storeLoopback(true)) {
			lastPath = 'settings'
			return
		}
		if (!this.supported) {
			lastPath = 'refused'
			throw new Error(NO_LOOPBACK)
		}
		try {
			this.engine.setLoopback?.(true, captureOptions(store))
			lastPath = 'engine'
		} catch (error) {
			lastPath = 'refused'
			this.forgetLevel()
			throw error
		}
	}

	stop(): void {
		this.forgetLevel()
		if (storeLoopback(false)) {
			lastPath = 'none'
			return
		}
		try {
			this.engine.setLoopback?.(false, captureOptions(findModule('getMediaEngine')))
		} catch {}
		lastPath = 'none'
	}

	forgetLevel(): void {
		if (this.listener == null) return
		try {
			this.engine.removeListener(VOICE_ACTIVITY, this.listener)
		} catch {}
		this.listener = null
	}
}

/**
 * One reason object for the whole session: Discord keeps its loopback reasons in
 * a set and matches them by identity, so the same object has to turn it off.
 */
const loopbackReason: Record<string, unknown> = { reason: 'mic-test', enabled: false }

/** How the last loopback attempt went, for the screen to report. */
let lastPath: 'none' | 'settings' | 'engine' | 'refused' = 'none'

export function loopbackPath(): string {
	return lastPath === 'settings'
		? 'through Discord settings'
		: lastPath === 'engine'
			? 'through the engine directly'
			: lastPath === 'refused'
				? 'refused by this build'
				: 'not tried yet'
}

/**
 * Turn loopback on the way Discord's own settings do: an AUDIO_SET_LOOPBACK
 * action, which makes the media engine store call setLoopback with the capture
 * settings it is already using. Returns whether the store took the reason.
 */
function storeLoopback(enabled: boolean): boolean {
	try {
		loopbackReason.enabled = enabled
		Dispatcher.dispatch({
			type: 'AUDIO_SET_LOOPBACK',
			loopbackReason,
			enabled,
		})
		const store = findModule('getMediaEngine')
		const reasons =
			typeof store?.getLoopbackReasons === 'function'
				? store.getLoopbackReasons()
				: null
		if (reasons != null && typeof reasons.has === 'function')
			return reasons.has(loopbackReason) === enabled
		return true
	} catch {
		return false
	}
}

export const NO_LOOPBACK =
	'This Discord build does not expose live monitoring, so the microphone cannot be played straight back.'

/** One recording: start the microphone, then stop it and get the file back. */
export class MicSession {
	private engine: Engine
	private listener: ((db: number) => void) | null = null
	private startedAt = 0

	constructor(engine: Engine) {
		this.engine = engine
	}

	async start(onLevel: (level: number) => void): Promise<void> {
		this.listener = (db: number) => {
			const heard = typeof db === 'number' ? db : FLOOR_DB
			onLevel(Math.max(0, Math.min(1, (heard - FLOOR_DB) / -FLOOR_DB)))
		}
		try {
			this.engine.on(VOICE_ACTIVITY, this.listener)
		} catch {
			this.listener = null
		}
		this.startedAt = Date.now()
		await this.engine.startLocalAudioRecording(
			captureOptions(findModule('getMediaEngine')),
		)
	}

	stop(): Promise<Recording> {
		this.forgetLevel()
		return new Promise((resolve, reject) => {
			const timer = setTimeout(
				() => reject(new Error('Discord did not hand back the recording.')),
				8000,
			)
			try {
				this.engine.stopLocalAudioRecording((uri, durationMs) => {
					clearTimeout(timer)
					if (typeof uri !== 'string' || uri.length === 0) {
						reject(new Error('The recording came back empty.'))
						return
					}
					const measured =
						typeof durationMs === 'number' && durationMs > 0
							? durationMs
							: Date.now() - this.startedAt
					resolve({ uri, durationMs: Math.round(measured) })
				})
			} catch (error) {
				clearTimeout(timer)
				reject(error)
			}
		})
	}

	forgetLevel(): void {
		if (this.listener == null) return
		try {
			this.engine.removeListener(VOICE_ACTIVITY, this.listener)
		} catch {}
		this.listener = null
	}
}

/** A sound that is playing right now. */
export type Playback = { stop(): void }

/**
 * Play a recorded file through Discord's sound player.
 *
 * The player takes (file, usage name, volume, audio channel). Which of those
 * combinations a given build accepts is not documented anywhere, so the ones
 * Discord itself uses are tried in turn and every failure is kept, so a build
 * that cannot play says why instead of going quiet.
 */
/** Discord's own sound on its CDN: a test of the player that needs no microphone. */
export const KNOWN_SOUND =
	'https://cdn.discordapp.com/assets/content/bc494fd6cda3f8f6472e9ce9e18bf8610b3318be283635dcae10dc5d341366b4.mp3'

/**
 * Play a file through Discord's sound player.
 *
 * The player takes (file, sound name, volume, output channel). This build has
 * two output channels, "default" and "voice". "voice" routes to the call stream,
 * which is only live during a call, so "default" is tried first: the plugin
 * plays outside a call. prepare() is where a build says it cannot open a file,
 * and its answer is kept so the screen can say why instead of going quiet.
 */
export async function playFile(Sound: any, uri: string): Promise<Playback> {
	const paths = [uri]
	if (!uri.startsWith('file://')) paths.push(`file://${uri}`)
	const channels = ['default', 'voice']
	const failures: string[] = []
	for (const path of paths) {
		for (const channel of channels) {
			let sound: any = null
			try {
				sound = new Sound(path, 'soundboard_sound', 1, channel)
				const ready =
					typeof sound.ensureSound === 'function' ? await sound.ensureSound() : sound
				if (ready == null) {
					failures.push(`${channel}: Discord could not open it`)
					continue
				}
				if (typeof sound.play === 'function') sound.play()
				else if (typeof sound.playWithListener === 'function') sound.playWithListener()
				return {
					stop: () => {
						try {
							sound?.stop()
						} catch {}
					},
				}
			} catch (error) {
				failures.push(`${channel}: ${explain(error)}`)
				try {
					sound?.stop()
				} catch {}
			}
		}
	}
	throw new Error(
		`Discord's sound player refused it (${failures.slice(0, 3).join('; ') || 'no reason given'}).`,
	)
}

function explain(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error)
	return text.length > 0 ? text : 'no reason given'
}
