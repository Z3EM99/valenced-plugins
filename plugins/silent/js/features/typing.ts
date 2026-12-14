/**
 * Silent Typing - from Palm's Silent Typing
 * (Valenced/valenced-community-plugins), GPL-3.0.
 *
 * Discord tells the channel you started typing. Dropping the event before it is
 * dispatched hides the indicator and nothing else.
 */
import { onFluxEventDispatched } from '@valenced/discord/flux'

type Cleanup = (...fns: Array<() => unknown>) => unknown

export function installSilentTyping(cleanup: Cleanup, on: () => boolean): void {
	cleanup(
		onFluxEventDispatched('TYPING_START_LOCAL', (payload: any) =>
			on() ? undefined : payload,
		),
	)
}
