import { Constants } from '@valenced/discord/common'
import { Stores, onFluxEventDispatched } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'

type Log = (message: string) => void
type Cleanup = (fn: () => void) => void

/**
 * One state is remembered for this long, so a single mute produces one request
 * even when the same state arrives through several payloads. It is not a limit on
 * how often the plugin acts: the next new mute is cleared straight away.
 */
const DEDUPE_MS = 60_000

/** How often the voice states are swept, to catch a state that was already there. */
const SWEEP_MS = 15_000

/** At most this many requests per guild in any minute. */
const PER_MINUTE = 5

/** At most this many requests per guild in any rolling ten minutes. */
const PER_TEN_MINUTES = 20

const TEN_MINUTES_MS = 10 * 60_000

const seen = new Map<string, number>()

/** When each guild last had a request sent, for the rate cap. */
const history = new Map<string, number[]>()

/** When the back-off line was last logged per guild, so it is not repeated. */
const backoffLogged = new Map<string, number>()

/**
 * Whether one more request fits under the cap for this guild.
 *
 * The first clear always fits: the lists are empty until something is sent.
 * When the cap is hit the plugin backs off and picks the state up again on the
 * next event or sweep, so it resumes on its own once the window has passed.
 */
function allow(guildId: string, log: Log): boolean {
	try {
		const t = Date.now()
		const list = (history.get(guildId) ?? []).filter(at => t - at < TEN_MINUTES_MS)
		history.set(guildId, list)

		const inMinute = list.filter(at => t - at < 60_000).length
		if (inMinute < PER_MINUTE && list.length < PER_TEN_MINUTES) return true

		const oldest = list.length ? list[0] : t
		const waitMs = Math.max(1_000, TEN_MINUTES_MS - (t - oldest))
		const last = backoffLogged.get(guildId) ?? 0
		if (t - last > 60_000) {
			backoffLogged.set(guildId, t)
			log(
				`backing off in ${guildId}: ${inMinute} request(s) in the last minute, ${list.length} in the last ten; resuming within ${Math.ceil(waitMs / 1000)}s`,
			)
		}
		return false
	} catch {
		return false
	}
}

/** Counts one request against the guild's cap. */
function record(guildId: string) {
	try {
		const list = history.get(guildId) ?? []
		list.push(Date.now())
		history.set(guildId, list)
	} catch {
		/* ignore */
	}
}

function prune() {
	const t = Date.now()
	for (const [key, at] of seen) {
		if (t - at > DEDUPE_MS) seen.delete(key)
	}
}

function selfId(): string {
	try {
		const s = Stores as any
		const user = s.UserStore?.getCurrentUser?.()
		if (user?.id) return String(user.id)
		if (typeof s.AuthenticationStore?.getId === 'function') {
			return String(s.AuthenticationStore.getId())
		}
	} catch {
		/* fall through */
	}
	return ''
}

/** Discord's own action creators for editing a member. */
function actions(): any {
	try {
		const mod: any = lookupModule(withProps('setServerMute', 'setServerDeaf'))
		if (typeof mod?.setServerMute === 'function') return mod
		if (typeof mod?.default?.setServerMute === 'function') return mod.default
	} catch {
		/* treat as missing */
	}
	return null
}

/** Whether the account holds this permission in the guild, asked of Discord's own store. */
function hasPermission(guildId: string, channelId: string, name: string): boolean {
	try {
		const perms: any = (Constants as any)?.Permissions
		const permission = perms?.[name]
		if (permission == null) return false
		const s = Stores as any
		const store: any = s.PermissionStore
		if (!store || typeof store.can !== 'function') return false

		const targets: any[] = []
		try {
			if (channelId) {
				const channel = s.ChannelStore?.getChannel?.(channelId)
				if (channel) targets.push(channel)
			}
		} catch {
			/* try the guild instead */
		}
		try {
			const guild = s.GuildStore?.getGuild?.(guildId)
			if (guild) targets.push(guild)
		} catch {
			/* nothing else to ask */
		}

		for (const target of targets) {
			try {
				if (store.can(permission, target) === true) return true
			} catch {
				/* try the next target */
			}
		}
	} catch {
		/* treat as no permission */
	}
	return false
}

function report(result: any, what: string, guildId: string, log: Log) {
	try {
		if (result && typeof result.catch === 'function') {
			result.catch((error: any) => {
				try {
					log(`${what} failed in ${guildId}: ${String(error?.message ?? error)}`)
				} catch {
					/* ignore */
				}
			})
		}
	} catch {
		/* ignore */
	}
}

/**
 * Clears a server mute or deafen that sits on the account itself.
 *
 * Runs from a gateway payload or a sweep, never from a render, and every path
 * swallows its errors: a failure here must never reach Discord's own code.
 */
function clearOne(state: any, log: Log, isOn: () => boolean) {
	try {
		if (!isOn()) return

		const guildId = state?.guildId == null ? '' : String(state.guildId)
		const userId = state?.userId == null ? '' : String(state.userId)
		if (!guildId || !userId) return

		const self = selfId()
		if (!self || userId !== self) return // never anyone else

		const mute = state?.mute === true
		const deaf = state?.deaf === true
		if (!mute && !deaf) return

		const key = `${guildId}:${userId}:${mute ? 'm' : ''}${deaf ? 'd' : ''}`
		const t = Date.now()
		const last = seen.get(key)
		if (last != null && t - last < DEDUPE_MS) return
		seen.set(key, t)
		prune()

		const channelId = state?.channelId == null ? '' : String(state.channelId)
		const creator = actions()
		if (!creator) {
			log('setServerMute and setServerDeaf were not found')
			return
		}

		if (mute) {
			if (!hasPermission(guildId, channelId, 'MUTE_MEMBERS')) {
				log(`no Mute Members in ${guildId}, leaving the server mute alone`)
			} else if (!allow(guildId, log)) {
				// Let the next event or sweep try again once the window has passed.
				seen.delete(key)
			} else {
				try {
					record(guildId)
					report(creator.setServerMute(guildId, userId, false), 'server unmute', guildId, log)
					log(`cleared the server mute on you in ${guildId}`)
				} catch (error) {
					log(`could not clear the server mute in ${guildId}: ${String(error)}`)
				}
			}
		}

		if (deaf) {
			if (!hasPermission(guildId, channelId, 'DEAFEN_MEMBERS')) {
				log(`no Deafen Members in ${guildId}, leaving the server deafen alone`)
			} else if (!allow(guildId, log)) {
				seen.delete(key)
			} else {
				try {
					record(guildId)
					report(creator.setServerDeaf(guildId, userId, false), 'server undeafen', guildId, log)
					log(`cleared the server deafen on you in ${guildId}`)
				} catch (error) {
					log(`could not clear the server deafen in ${guildId}: ${String(error)}`)
				}
			}
		}
	} catch (error) {
		try {
			log(`could not handle a voice state: ${String(error)}`)
		} catch {
			/* ignore */
		}
	}
}

/** Reads every voice state there is, so a state that arrived before the plugin started is caught. */
function sweep(log: Log, isOn: () => boolean) {
	try {
		if (!isOn()) return
		const all: any = (Stores as any).VoiceStateStore?.getAllVoiceStates?.()
		if (!all || typeof all !== 'object') return

		for (const [guildId, byUser] of Object.entries<any>(all)) {
			if (!byUser || typeof byUser !== 'object') continue
			for (const [userId, state] of Object.entries<any>(byUser)) {
				if (!state) continue
				clearOne(
					{
						guildId,
						userId,
						mute: state.mute,
						deaf: state.deaf,
						channelId: state.channelId,
					},
					log,
					isOn,
				)
			}
		}
	} catch (error) {
		try {
			log(`could not read the voice states: ${String(error)}`)
		} catch {
			/* ignore */
		}
	}
}

/** Watches for a server mute or deafen landing on the account, and clears it. */
export function startGuard(cleanup: Cleanup, log: Log, isOn: () => boolean) {
	try {
		cleanup(
			onFluxEventDispatched('VOICE_STATE_UPDATES', (payload: any) => {
				try {
					const list = payload?.voiceStates
					if (Array.isArray(list)) {
						for (const state of list) clearOne(state, log, isOn)
					}
				} catch {
					/* never break the dispatcher */
				}
				return payload
			}),
		)
		log('watching VOICE_STATE_UPDATES')
	} catch (error) {
		log(`could not watch VOICE_STATE_UPDATES: ${String(error)}`)
	}

	try {
		cleanup(
			onFluxEventDispatched('VOICE_STATE_UPDATE', (payload: any) => {
				try {
					clearOne(payload, log, isOn)
				} catch {
					/* never break the dispatcher */
				}
				return payload
			}),
		)
	} catch {
		/* the batched event above covers this client */
	}

	try {
		sweep(log, isOn)
	} catch {
		/* ignore */
	}

	try {
		const timer = setInterval(() => {
			try {
				sweep(log, isOn)
			} catch {
				/* ignore */
			}
		}, SWEEP_MS)
		cleanup(() => {
			try {
				clearInterval(timer)
			} catch {
				/* ignore */
			}
		})
	} catch (error) {
		log(`could not start the sweep: ${String(error)}`)
	}
}
