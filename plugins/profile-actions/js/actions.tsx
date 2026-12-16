/*
 * Part of Profile Actions, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { createFilterGenerator } from '@valenced/modules/finders/filters'
import { after } from '@valenced/patcher'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { copy, log, noteError, toast } from './log'
import { settings } from './store'
import type { ReactElement, ReactNode } from 'react'

type Any = Record<string, any>
type Render = (...args: unknown[]) => ReactNode

const CDN = 'https://cdn.discordapp.com'
const ACCENT = '#5865f2'

const stores = () => Stores as unknown as Record<string, any>

/** Some of Discord's elements carry an older $$typeof, which isValidElement rejects. */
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

/** The extension Discord keeps for a hash: animated avatars and banners are gifs. */
const extOf = (hash: string): string => (hash.startsWith('a_') ? 'gif' : 'png')

export function avatarUrl(user: Any): string | undefined {
	const hash = typeof user?.avatar === 'string' ? user.avatar : null
	if (hash) {
		return `${CDN}/avatars/${user.id}/${hash}.${extOf(hash)}?size=1024`
	}
	try {
		const index = Number((BigInt(String(user.id)) >> 22n) % 6n)
		return `${CDN}/embed/avatars/${index}.png`
	} catch {
		return undefined
	}
}

function bannerHash(userId: string, user: Any): string | undefined {
	try {
		const profile = stores()?.UserProfileStore?.getUserProfile?.(userId)
		const hash = profile?.banner ?? user?.banner
		return typeof hash === 'string' ? hash : undefined
	} catch {
		return typeof user?.banner === 'string' ? user.banner : undefined
	}
}

export function bannerUrl(userId: string, user: Any): string | undefined {
	const hash = bannerHash(userId, user)
	return hash ? `${CDN}/banners/${userId}/${hash}.${extOf(hash)}?size=1024` : undefined
}

async function open(url: string | undefined, what: string): Promise<void> {
	if (!url) {
		toast(`مفيش ${what} هنا`)
		return
	}
	try {
		await Linking.openURL(url)
		log(`${what}: opened`)
	} catch (error) {
		noteError(what, error)
		copy(url, 'مقدرتش أفتحها، اللينك اتنسخ')
	}
}

function Pill({
	label,
	onPress,
}: {
	label: string
	onPress: () => void
}) {
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={label}
			style={({ pressed }: { pressed: boolean }) => [
				styles.pill,
				pressed && styles.pressed,
			]}
		>
			<Text style={styles.label}>{label}</Text>
		</Pressable>
	)
}

/** The four buttons, each one only when its switch is on. */
function Actions({ user }: { user: Any }) {
	const current = settings()
	const userId = String(user.id)
	const buttons: ReactNode[] = []

	if (current.avatar) {
		buttons.push(
			<Pill
				key="avatar"
				label="الصورة"
				onPress={() => {
					void open(avatarUrl(user), 'الصورة')
				}}
			/>,
		)
	}
	if (current.banner) {
		buttons.push(
			<Pill
				key="banner"
				label="الغلاف"
				onPress={() => {
					void open(bannerUrl(userId, user), 'الغلاف')
				}}
			/>,
		)
	}
	if (current.id) {
		buttons.push(
			<Pill
				key="id"
				label="الآي دي"
				onPress={() => copy(userId, 'الآي دي اتنسخ')}
			/>,
		)
	}
	if (current.link) {
		buttons.push(
			<Pill
				key="link"
				label="اللينك"
				onPress={() =>
					copy(`https://discord.com/users/${userId}`, 'اللينك اتنسخ')
				}
			/>,
		)
	}

	if (buttons.length === 0) return null
	return <View style={styles.row}>{buttons}</View>
}

/** Puts the buttons under everything the profile already draws. */
function withActions(tree: ReactNode): ReactNode {
	try {
		if (!settings().enabled) return tree
		const user = findUser(tree)
		if (!user || typeof user.id !== 'string') return tree
		if (!isElement(tree)) return tree

		const children = tree.props.children
		if (children == null) return tree

		return (
			<View style={styles.column}>
				{children}
				<Actions user={user} />
			</View>
		)
	} catch (error) {
		noteError('profile', error)
		return tree
	}
}

/** withName cannot see through memo(), so the profile header is matched by the name it keeps. */
const withProfileHeader = createFilterGenerator(
	([name]: [string], _scope: unknown, exports: Any) =>
		(typeof exports?.default === 'function' && exports.default.name === name) ||
		(typeof exports?.type === 'function' && exports.type.name === name),
	([name]: [string]) => `z3em99.profile-actions.named(${name})`,
) as unknown as (name: string) => any

export function patchProfile(cleanup: (fn: () => unknown) => unknown): void {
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

					cleanup(after(host, key, (tree: ReactNode) => withActions(tree)))
					log('profile header found')
				},
				{ returnNamespace: true, max: 1 } as never,
			),
		)
	} catch (error) {
		noteError('profile header', error)
	}
}

const styles = StyleSheet.create({
	column: { flexDirection: 'column' },
	row: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		marginTop: 10,
	},
	pill: {
		borderWidth: 1,
		borderColor: ACCENT,
		borderRadius: 999,
		paddingHorizontal: 14,
		paddingVertical: 6,
	},
	pressed: { opacity: 0.6 },
	label: { color: ACCENT, fontSize: 13, fontWeight: '600' },
})
