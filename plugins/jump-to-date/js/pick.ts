/*
 * Part of Jump to Date, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Choosing the day's first message out of what came back. Kept on its own, with
 * no app modules in sight, so the rule can be checked on a computer: the API's
 * order for `after` is not something this plugin wants to depend on, so the
 * lowest id inside the day wins whatever order the answer arrives in.
 */
import { timeOfSnowflake } from './time'

type Message = { id?: unknown }

export interface FirstOfDay {
	id: string
	at: number
}

export function pickFirstOfDay(
	messages: readonly Message[],
	dayStart: number,
	dayEnd: number,
): FirstOfDay | null {
	let best: FirstOfDay | null = null

	for (const message of messages) {
		if (typeof message?.id !== 'string') continue
		const at = timeOfSnowflake(message.id)
		// A message from before this day is not ours, and neither is one from
		// after it: an empty day answers with the days that follow it.
		if (at < dayStart || at >= dayEnd) continue
		if (best === null || at < best.at) best = { id: message.id, at }
	}

	return best
}
