/**
 * Copy Look.
 *
 * Puts a Copy look button next to the name on any profile he opens. The button
 * only opens the sheet; the sheet only reads until Apply is pressed.
 *
 * The header it hooks is Discord's own UserProfilePrimaryInfo, which carries the
 * user being viewed, so the button always knows whose profile it sits on.
 */

import { getModules } from '@valenced/modules/finders'
import { createFilterGenerator } from '@valenced/modules/finders/filters'
import { after } from '@valenced/patcher'
import { cloneElement, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { currentUserId } from './look'
import SettingsComponent from './settings'
import { CopySheetModal } from './sheet'
import { DefaultSettings, type Settings, state } from './state'
import { palette } from './theme'
import type { ReactElement, ReactNode } from 'react'

type Any = Record<string, any>
type Render = (...args: unknown[]) => ReactNode

// Some of Discord's elements carry an older $$typeof, which isValidElement rejects
function isElement(node: unknown): node is ReactElement<Any> {
	const candidate = node as { $$typeof?: unknown; props?: unknown } | null
	return (
		typeof candidate === 'object' &&
		candidate !== null &&
		candidate.$$typeof !== undefined &&
		typeof candidate.props === 'object'
	)
}

function findUser(node: ReactNode, depth = 0): Any | undefined {
	if (depth > 8 || !isElement(node)) return undefined
	const props = node.props as Any
	if (props?.user && typeof props.user.id === 'string') return props.user

	const children = props?.children
	if (Array.isArray(children)) {
		for (const child of children) {
			const found = findUser(child, depth + 1)
			if (found) return found
		}
		return undefined
	}

	return findUser(children, depth + 1)
}

function CopyLookButton({ userId }: { userId: string }) {
	const [open, setOpen] = useState(false)

	return (
		<>
			<Pressable
				onPress={() => setOpen(true)}
				style={({ pressed }) => [styles.button, pressed && styles.pressed]}
				accessibilityRole="button"
				accessibilityLabel="Copy look"
				accessibilityHint="Opens a preview of this profile's look before anything is applied"
			>
				<Text style={styles.label}>Copy look</Text>
			</Pressable>
			<CopySheetModal
				userId={open ? userId : null}
				onClose={() => setOpen(false)}
			/>
		</>
	)
}

function withButton(tree: ReactNode): ReactNode {
	try {
		const user = findUser(tree)
		if (!user) return tree
		if (user.id === currentUserId()) return tree
		if (!isElement(tree)) return tree

		const children = tree.props.children
		if (children == null) return tree

		return cloneElement(
			tree,
			undefined,
			<View style={styles.row}>
				<View style={styles.name}>{children}</View>
				<CopyLookButton userId={user.id} />
			</View>,
		)
	} catch {
		return tree
	}
}

// withName cannot see through memo(), so the header is matched by the name the
// component keeps in either shape: a plain export, or a memo whose type carries
// the same name.
const withProfileHeader = createFilterGenerator(
	([name]: [string], _scope: unknown, exports: Any) =>
		(typeof exports?.default === 'function' && exports.default.name === name) ||
		(typeof exports?.type === 'function' && exports.type.name === name),
	([name]: [string]) => `z3em99.copy-look.named(${name})`,
) as unknown as (name: string) => any

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DefaultSettings },

	start({ cleanup, plugin, jsonStorage }) {
		state.storage = jsonStorage as unknown as typeof state.storage

		if (plugin.startedLate) {
			plugin.requireReload()
			return
		}

		try {
			cleanup(
				getModules(
					withProfileHeader('UserProfilePrimaryInfo'),
					module => {
						const host = module as unknown as Record<string, Render>
						const key =
							typeof host.default === 'function'
								? 'default'
								: typeof host.type === 'function'
									? 'type'
									: null
						if (!key) return

						cleanup(after(host, key, tree => withButton(tree)))
					},
					{ returnNamespace: true, max: 1 },
				),
			)
		} catch (error) {
			plugin.reportError(`copy look button: ${String(error)}`)
		}
	},

	SettingsComponent,
})

const styles = StyleSheet.create({
	row: { flexDirection: 'row', alignItems: 'center' },
	name: { flex: 1 },
	button: {
		borderWidth: 1,
		borderColor: palette.accent,
		borderRadius: 999,
		paddingHorizontal: 14,
		paddingVertical: 6,
		marginLeft: 10,
		alignSelf: 'center',
	},
	pressed: { opacity: 0.65 },
	label: { color: palette.accent, fontSize: 13, fontWeight: '600' },
})
