/*
 * Part of Snippets, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import { getModules } from '@valenced/modules/finders'
import { withName } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { createElement } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { log, noteError } from './log'
import SettingsComponent from './settings'
import { bind, DEFAULTS, settings } from './store'
import { applySuggestion, draftOf, openChannel, suggestionFor } from './suggestion'
import type { ReactNode } from 'react'
import type { Settings } from './store'

/** The chip that offers the phrase above the message bar. */
function Chip({ text, onPress }: { text: string; onPress: () => void }) {
	return (
		<Pressable
			onPress={onPress}
			style={({ pressed }: { pressed: boolean }) => [styles.chip, pressed && styles.pressed]}
			accessibilityRole="button"
			accessibilityLabel="Insert snippet"
		>
			<Text style={styles.label}>SHORTCUT</Text>
			<Text style={styles.phrase} numberOfLines={2}>
				{text}
			</Text>
			<Text style={styles.hint}>Tap to insert</Text>
		</Pressable>
	)
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ cleanup, jsonStorage, plugin }) {
		bind(jsonStorage)
		log('Snippets 1.0.5 started')

		cleanup(() => bind(null))

		if (plugin?.startedLate) plugin.requireReload?.()

		// The message bar redraws on every keystroke, which is where the offer sits.
		cleanup(
			getModules(
				withName('ChatInput'),
				(module: any) => {
					if (typeof module?.type !== 'function') return
					cleanup(
						instead(module, 'type', function (this: unknown, args: any[], original: any) {
							const tree = Reflect.apply(original, this, args) as ReactNode
							try {
								if (!settings().enabled) return tree
								const id = openChannel()
								if (!id) return tree
								const suggestion = suggestionFor(draftOf(id))
								if (!suggestion) return tree
								return createElement(
									View,
									{ style: styles.wrap },
									createElement(Chip, {
										key: 'snippet-chip',
										text: suggestion.snippet.text,
										onPress: () => applySuggestion(id, suggestion),
									}),
									tree,
								)
							} catch (error) {
								noteError('chip', error)
								return tree
							}
						}),
					)
					log('watching the message bar')
				},
				{ max: 1 } as never,
			),
		)
	},
	SettingsComponent,
})

const styles = StyleSheet.create({
	wrap: { flexDirection: 'column' },
	chip: {
		backgroundColor: '#1e1f22',
		borderColor: '#5865f2',
		borderRadius: 18,
		borderWidth: 2,
		marginHorizontal: 12,
		marginBottom: 6,
		paddingHorizontal: 14,
		paddingVertical: 10,
	},
	pressed: { opacity: 0.7 },
	label: { color: '#8a8d93', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
	phrase: { color: '#f2f3f5', fontSize: 16, marginTop: 4 },
	hint: { color: '#5865f2', fontSize: 13, marginTop: 6 },
})
