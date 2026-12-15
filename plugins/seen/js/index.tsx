/*
 * Part of Seen, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withName } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { log, noteError } from './log'
import { fetchReceipts } from './net'
import { markSeen } from './receipts'
import { forgetNewest, laterThan, styleRow } from './rows'
import SettingsComponent from './settings'
import { bind, DEFAULTS, settings } from './store'
import type { Settings } from './store'

interface RowManager {
	prototype: {
		generate(args: unknown): unknown
	}
}

/** How often this phone asks the relay whether anything was read. */
const POLL_MS = 15_000
/** The relay keeps about twelve hours, so that is as far back as a first ask goes. */
const CATCH_UP = 12 * 60 * 60

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage }) {
		bind(jsonStorage)
		log('Seen 1.0.0 started')

		cleanup(() => {
			bind(null)
			forgetNewest()
		})

		cleanup(
			getModules(withName<RowManager>('RowManager'), RowManager => {
				const prototype = RowManager?.prototype
				if (!prototype || typeof prototype.generate !== 'function') {
					log('RowManager.generate is missing, so no receipt is drawn')
					return
				}

				cleanup(
					instead(
						prototype,
						'generate',
						function (
							this: unknown,
							args: any[],
							original: (...params: any[]) => any,
						) {
							const row = original.apply(this, args)
							try {
								return styleRow(row as never)
							} catch (error) {
								noteError('row', error)
								return row
							}
						},
					),
				)

				log('watching the chat rows')
			}),
		)

		// The receipts arrive on this phone's own topic: the other phone publishes
		// there the moment it draws the message. Nothing is read from Discord.
		let stopped = false
		let busy = false
		let since = Math.floor(Date.now() / 1000) - CATCH_UP

		const ask = async (): Promise<void> => {
			if (stopped || busy) return
			const stores = Stores as unknown as Record<string, any>
			let me: string | undefined
			try {
				me = stores?.UserStore?.getCurrentUser?.()?.id
			} catch {
				me = undefined
			}
			if (!me) return

			busy = true
			try {
				const poll = await fetchReceipts(me, since)
				since = poll.until
				if (poll.receipts.length === 0) return

				let changed = false
				for (const receipt of poll.receipts) {
					const read = readUpTo(stores, receipt.channelId, receipt.messageId, me)
					if (read.length === 0) continue
					for (const id of read) markSeen(id, receipt.at)
					changed = true
				}
				if (!changed) return

				log(`receipts: ${poll.receipts.length} new, redrawing`)
				try {
					stores?.MessageStore?.emitChange?.()
				} catch {
					// Drawing again is a bonus; the line is right on the next redraw.
				}
			} catch (error) {
				noteError('relay', error)
			} finally {
				busy = false
			}
		}

		const timer = setInterval(() => {
			void ask()
		}, POLL_MS)
		cleanup(() => {
			stopped = true
			clearInterval(timer)
		})

		if (settings().enabled) void ask()
	},
	SettingsComponent,
})

/**
 * A receipt says the other side read up to one message, so every message of
 * yours at or above it in that chat was read too. Only messages this phone can
 * see count, which is also what keeps a made-up receipt from marking anything.
 */
function readUpTo(
	stores: Record<string, any>,
	channelId: string,
	messageId: string,
	me: string,
): string[] {
	const ids: string[] = []
	try {
		const found = stores?.MessageStore?.getMessage?.(channelId, messageId)
		if (!found) return ids

		const list = stores?.MessageStore?.getMessages?.(channelId)
		const array = Array.isArray(list?._array)
			? list._array
			: typeof list?.toArray === 'function'
				? list.toArray()
				: []
		if (array.length === 0) {
			const author = found.authorId ?? found.author?.id
			return author === me ? [messageId] : ids
		}

		for (const message of array) {
			if (!message?.id) continue
			const author = message.authorId ?? message.author?.id
			if (author !== me) continue
			if (message.id === messageId || !laterThan(messageId, message.id)) {
				ids.push(message.id)
			}
		}
	} catch {
		// Not loaded: the receipt stays unclaimed and is asked for again later.
	}
	return ids
}
