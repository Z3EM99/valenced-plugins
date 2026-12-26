/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Where the chip is drawn: inside the message bar, above its input.
 *
 * The message bar is the one part of the chat screen that is always there while
 * he is typing and sending, it is anchored to the bottom of the screen, and it
 * is already a column. Putting the chip at the top of it means the chip grows
 * the bar upwards for a few seconds: the messages move up rather than being
 * covered, and nothing is drawn over the input he is about to use again.
 *
 * The bar is found by the name Discord gives its component, the same way
 * Transparent Chat finds it, and the patch hands the bar's own tree back
 * untouched with the chip in front of it. If the lookup fails, the plugin still
 * watches sends and says so in the log instead of throwing.
 */
import { getModules } from '@valenced/modules/finders'
import {
	createFilterGenerator,
	FilterScopes,
} from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { createElement } from 'react'
import { StyleSheet, View } from 'react-native'
import { UndoChip } from './chip'
import { ChipGuard } from './guard'
import { log, noteError } from './log'
import type { Filter } from '@valenced/modules/finders/filters'
import type { ReactNode } from 'react'

type Any = Record<string, any>

let patched = false

/** A module whose component carries this name, however it was wrapped. */
function withComponentNamed(name: string): Filter<{ Result: any; Scopes: any }> {
	const filter = createFilterGenerator(
		([wanted], _id, exports: Any) => {
			const type = exports?.type
			if (typeof type !== 'function') return false
			return type.displayName === wanted || type.name === wanted
		},
		([wanted]) => `com.z3em99.undo-send.chatInput(${wanted})`,
		FilterScopes.Initialized,
	) as unknown as (wanted: string) => Filter<{ Result: any; Scopes: any }>
	return filter(name)
}

/**
 * The chip and the bar, in one column. The chip goes through the guard, so a
 * throw in it costs the chip and nothing else: the bar's own tree is a sibling
 * and is drawn whatever happens above it.
 */
function ChipHost({ tree }: { tree: ReactNode }) {
	return (
		<View style={styles.shell}>
			<ChipGuard>
				<UndoChip />
			</ChipGuard>
			{tree}
		</View>
	)
}

export function installChip(
	cleanup: (fn: () => unknown) => unknown,
): void {
	try {
		cleanup(
			getModules(withComponentNamed('ChatInput'), (exports: Any) => {
				if (patched) return
				if (typeof exports?.type !== 'function') return
				try {
					cleanup(
						instead(exports, 'type', function (
							this: unknown,
							args: unknown[],
							original: (...params: unknown[]) => unknown,
						) {
							const tree = Reflect.apply(original, this, args)
							try {
								return createElement(ChipHost, {
									key: 'undo-send-host',
									tree: tree as ReactNode,
								})
							} catch (error) {
								noteError('chip', error)
								return tree
							}
						}),
					)
					patched = true
					log('the chip sits above the message bar')
				} catch (error) {
					noteError('chip patch', error)
				}
			}),
		)
	} catch (error) {
		noteError('chip lookup', error)
	}
}

const styles = StyleSheet.create({
	shell: {
		flexDirection: 'column',
		width: '100%',
	},
})
