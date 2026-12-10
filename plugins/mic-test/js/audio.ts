/**
 * The mic test itself.
 *
 * Nothing here is a private Valenced API. It uses the same calls Discord makes
 * when it records a voice message and when it previews a sound it just
 * recorded, and it finds those calls the way every Valenced plugin finds
 * Discord's internals: by looking for the module that carries them.
 *
 * Two Discord pieces are involved:
 * - the media engine, which owns the microphone and can record it to a file
 * - the sound player, which can play a file back
 */
import { PermissionsAndroid, Platform } from 'react-native'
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
	if (
		engine == null ||
		typeof engine.startLocalAudioRecording !== 'function' ||
		typeof engine.stopLocalAudioRecording !== 'function'
	)
		throw new Error('This Discord build cannot record from the microphone.')
	return engine as Engine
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
 * ask the same way it does. A refusal is reported by the recording attempt.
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
		await this.engine.startLocalAudioRecording({
			echoCancellation: true,
			echoCancellationPreEcho: false,
			noiseSuppression: true,
			automaticGainControlConfig: { enabled: true },
			noiseCancellation: null,
		})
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

	/** Stop the meter without touching the recording. */
	forgetLevel(): void {
		if (this.listener == null) return
		try {
			this.engine.removeListener(VOICE_ACTIVITY, this.listener)
		} catch {}
		this.listener = null
	}
}

/** A sound that is playing right now. */
export type Playback = { done: Promise<boolean>; stop(): void }

export function playFile(Sound: any, uri: string): Playback {
	// The same shape Discord uses to preview a sound it just recorded: the file
	// itself, the usage name, the volume, and the audio channel to play on.
	const sound = new Sound(uri, 'soundboard_sound', 1, 'voice')
	const done: Promise<boolean> = Promise.resolve(sound.playWithListener?.())
		.then(() => true)
		.catch(() => false)
	return {
		done,
		stop: () => {
			try {
				sound.stop()
			} catch {}
		},
	}
}
