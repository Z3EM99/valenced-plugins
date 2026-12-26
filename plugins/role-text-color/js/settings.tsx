/*
 * Part of Role Text Color, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The plugin's page, drawn with Discord's own settings rows so it follows
 * whatever theme the app is on: one switch, a row that copies the log, and the
 * blacklist of servers and members that keep Discord's own colour.
 */
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import { useState } from 'react'
import {
	Image,
	Pressable,
	Text as RNText,
	ScrollView,
	TextInput,
	View,
} from 'react-native'
import { iconName } from './icons'
import { copyLog } from './log'
import {
	bind,
	update,
	useSettings,
	withBlockedPerson,
	withBlockedServer,
} from './store'
import type { PluginApi } from '@valenced/plugins/types'
import type { Settings } from './store'

const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design

/**
 * The design text is resolved when the screen draws, not when the module is
 * evaluated, so a build that loads plugins early still gets it.
 */
const Text = (props: any) => {
	const Real = (Design as any).Text
	return <Real {...props} />
}

const icon = iconName([
	'PaintPaletteIcon',
	'PaintbrushThinIcon',
	'PaletteIcon',
	'BrushIcon',
])

const blockIcon = iconName([
	'CircleSlashIcon',
	'SlashIcon',
	'NoEntryIcon',
	'EyeSlashIcon',
	'BanIcon',
])

/** A person Discord already knows about, for the blacklist search. */
interface KnownUser {
	id: string
	name: string
	handle?: string
	avatar?: string
}

/** A server Discord already knows about, for the blacklist search. */
interface KnownServer {
	id: string
	name: string
	icon?: string
	members?: number
}

const CDN = 'https://cdn.discordapp.com'

/** The avatar URL for a user id and avatar hash, in the shape the client uses. */
function avatarUrl(id: string, hash?: string | null): string | undefined {
	if (!id || !hash) return undefined
	const ext = hash.startsWith('a_') ? 'gif' : 'png'
	return `${CDN}/avatars/${id}/${hash}.${ext}?size=96`
}

/** The icon URL for a server id and icon hash, in the shape the client uses. */
function serverIconUrl(id: string, hash?: string): string | undefined {
	if (!id || !hash) return undefined
	return `${CDN}/icons/${id}/${hash}.png?size=96`
}

/** A user as Discord holds them, for the fields the client fills in itself. */
function cachedUser(id: string): any {
	try {
		const users = (
			Stores as unknown as {
				UserStore?: { getUser?: (userId: string) => any }
			}
		)?.UserStore
		return users?.getUser?.(id)
	} catch {
		return undefined
	}
}

/** The avatar hash on a user record, whichever name this build gives it. */
function hashOf(user: any): string | undefined {
	const hash = user?.avatar ?? user?.avatarHash
	return typeof hash === 'string' && hash ? hash : undefined
}

/** The picture for a person, from the hash the list holds or from the cache. */
function personAvatar(id: string, hash?: string): string | undefined {
	const saved = avatarUrl(id, hash)
	if (saved) return saved
	const user = cachedUser(id)
	try {
		if (typeof user?.getAvatarURL === 'function') {
			const url = user.getAvatarURL(undefined, 96, false)
			if (typeof url === 'string' && url) return url
		}
	} catch {
		// Fall back to the hash.
	}
	return avatarUrl(id, hashOf(user))
}

/** Everyone Discord has cached on this phone, friends first. */
function knownUsers(): KnownUser[] {
	try {
		const stores = Stores as unknown as {
			UserStore?: {
				getCurrentUser?: () => any
				getUsers?: () => Record<string, any>
			}
			RelationshipStore?: { getFriendIDs?: () => string[] }
		}
		const me = stores?.UserStore?.getCurrentUser?.()?.id
		const all = stores?.UserStore?.getUsers?.() ?? {}
		const friends = new Set<string>(
			stores?.RelationshipStore?.getFriendIDs?.() ?? [],
		)
		const list: KnownUser[] = []
		for (const user of Object.values(all)) {
			const id: string | undefined = user?.id
			if (!id || id === me || user?.bot) continue
			const name: string = user?.globalName || user?.username || 'Unknown'
			list.push({
				id,
				name,
				handle: user?.username ? `@${user.username}` : undefined,
				avatar: hashOf(user),
			})
		}
		list.sort((a, b) => {
			const friend = Number(friends.has(b.id)) - Number(friends.has(a.id))
			return friend !== 0 ? friend : a.name.localeCompare(b.name)
		})
		return list
	} catch {
		return []
	}
}

/** Every server on this phone, by name. */
function knownServers(): KnownServer[] {
	try {
		const store = (
			Stores as unknown as {
				GuildStore?: { getGuilds?: () => Record<string, any> }
			}
		)?.GuildStore
		const all = store?.getGuilds?.() ?? {}
		const list: KnownServer[] = []
		for (const guild of Object.values(all)) {
			const id: string | undefined = guild?.id
			if (!id) continue
			const members = Number(guild?.memberCount ?? guild?.member_count)
			list.push({
				id,
				name:
					typeof guild?.name === 'string' && guild.name
						? guild.name
						: 'A server',
				icon:
					typeof guild?.icon === 'string' && guild.icon
						? guild.icon
						: undefined,
				members: Number.isFinite(members) && members > 0 ? members : undefined,
			})
		}
		list.sort((a, b) => a.name.localeCompare(b.name))
		return list
	} catch {
		return []
	}
}

/** What the Blacklist row says it holds. */
function blacklistLabel(settings: Settings): string {
	const people = settings.blockedPeople.length
	const servers = settings.blockedServers.length
	if (people === 0 && servers === 0) return 'None yet'
	const parts: string[] = []
	if (servers > 0) parts.push(servers === 1 ? '1 server' : `${servers} servers`)
	if (people > 0) parts.push(people === 1 ? '1 member' : `${people} members`)
	return `${parts.join(' and ')} keep Discord's own colour`
}

/** One member on the blacklist, or one in the search results waiting to be added. */
function BlockedPersonLine({
	name,
	handle,
	avatar,
	onAdd,
	onRemove,
}: {
	name: string
	handle?: string
	avatar?: string
	onAdd?: () => void
	onRemove?: () => void
}) {
	return (
		<View style={styles.personRow}>
			{avatar ? (
				<Image source={{ uri: avatar }} style={styles.personAvatar} />
			) : (
				<View style={[styles.personAvatar, styles.personInitial]}>
					<RNText style={styles.personInitialText}>
						{name.trim().charAt(0).toUpperCase() || '?'}
					</RNText>
				</View>
			)}
			<View style={styles.personText}>
				<Text variant="body-md/medium" color="text-default">
					{name}
				</Text>
				{handle ? (
					<Text variant="body-sm/medium" color="text-muted">
						{handle}
					</Text>
				) : null}
			</View>
			{onAdd ? (
				<Pressable
					onPress={onAdd}
					style={styles.personAdd}
					accessibilityLabel={`Leave ${name} out`}
					hitSlop={10}
				>
					<RNText style={styles.personAddText}>+</RNText>
				</Pressable>
			) : null}
			{onRemove ? (
				<Pressable
					onPress={onRemove}
					style={styles.personRemove}
					accessibilityLabel={`Take ${name} off the blacklist`}
					hitSlop={10}
				>
					<RNText style={styles.personRemoveText}>✕</RNText>
				</Pressable>
			) : null}
		</View>
	)
}

/** One server on the blacklist, or one in the search results. */
function BlockedServerLine({
	name,
	members,
	icon: serverIcon,
	onAdd,
	onRemove,
}: {
	name: string
	members?: number
	icon?: string
	onAdd?: () => void
	onRemove?: () => void
}) {
	return (
		<View style={styles.personRow}>
			{serverIcon ? (
				<Image source={{ uri: serverIcon }} style={styles.serverAvatar} />
			) : (
				<View style={[styles.serverAvatar, styles.personInitial]}>
					<RNText style={styles.personInitialText}>
						{name.trim().charAt(0).toUpperCase() || '?'}
					</RNText>
				</View>
			)}
			<View style={styles.personText}>
				<Text variant="body-md/medium" color="text-default">
					{name}
				</Text>
				{members ? (
					<Text variant="body-sm/medium" color="text-muted">
						{members === 1 ? '1 member' : `${members} members`}
					</Text>
				) : null}
			</View>
			{onAdd ? (
				<Pressable
					onPress={onAdd}
					style={styles.personAdd}
					accessibilityLabel={`Leave ${name} out`}
					hitSlop={10}
				>
					<RNText style={styles.personAddText}>+</RNText>
				</Pressable>
			) : null}
			{onRemove ? (
				<Pressable
					onPress={onRemove}
					style={styles.personRemove}
					accessibilityLabel={`Take ${name} off the blacklist`}
					hitSlop={10}
				>
					<RNText style={styles.personRemoveText}>✕</RNText>
				</Pressable>
			) : null}
		</View>
	)
}

/**
 * The servers and members left out of the role colours: what is already on the
 * list, and a search over both to add one. Nothing here takes a colour.
 */
function BlacklistPage({
	settings,
	onBack,
}: {
	settings: Settings
	onBack: () => void
}) {
	const [query, setQuery] = useState('')
	const search = query.trim().toLowerCase()
	const backIcon = iconName([
		'ChevronLeftIcon',
		'ArrowLeftIcon',
		'ChevronSmallLeftIcon',
	])

	const addPerson = (user: KnownUser) =>
		update({
			blockedPeople: withBlockedPerson(settings.blockedPeople, {
				id: user.id,
				name: user.name,
				avatar: user.avatar,
			}),
		})

	const addServer = (server: KnownServer) =>
		update({
			blockedServers: withBlockedServer(settings.blockedServers, {
				id: server.id,
				name: server.name,
				icon: server.icon,
			}),
		})

	const servers = search
		? knownServers()
				.filter(server => server.name.toLowerCase().includes(search))
				.filter(
					server =>
						!settings.blockedServers.some(item => item.id === server.id),
				)
				.slice(0, 30)
		: []
	const people = search
		? knownUsers()
				.filter(user =>
					`${user.name} ${user.handle ?? ''}`.toLowerCase().includes(search),
				)
				.filter(
					user => !settings.blockedPeople.some(item => item.id === user.id),
				)
				.slice(0, 30)
		: []
	const empty =
		settings.blockedPeople.length === 0 && settings.blockedServers.length === 0

	return (
		<Page>
			<ScrollView>
				<View style={styles.page}>
					<TableRowGroup>
						<TableRow
							icon={
								backIcon ? <TableRowAssetIcon name={backIcon} /> : undefined
							}
							label="Back"
							onPress={onBack}
						/>
					</TableRowGroup>

					<View style={styles.note}>
						<Text variant="body-sm/medium" color="text-muted">
							Nothing on this list is recoloured. Their messages stay exactly as
							Discord draws them.
						</Text>
					</View>

					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder="Search a server or a member"
						placeholderTextColor="#949ba4"
						autoCapitalize="none"
						autoCorrect={false}
						style={styles.search}
						accessibilityLabel="Search a server or a member"
					/>

					{settings.blockedServers.length > 0 ? (
						<View style={styles.group}>
							<Text variant="body-xs/semibold" color="text-muted">
								{`SERVERS · ${settings.blockedServers.length}`}
							</Text>
							<View style={styles.card}>
								{settings.blockedServers.map(server => (
									<BlockedServerLine
										key={server.id}
										name={server.name}
										icon={serverIconUrl(server.id, server.icon)}
										onRemove={() =>
											update({
												blockedServers: settings.blockedServers.filter(
													item => item.id !== server.id,
												),
											})
										}
									/>
								))}
							</View>
						</View>
					) : null}

					{settings.blockedPeople.length > 0 ? (
						<View style={styles.group}>
							<Text variant="body-xs/semibold" color="text-muted">
								{`MEMBERS · ${settings.blockedPeople.length}`}
							</Text>
							<View style={styles.card}>
								{settings.blockedPeople.map(person => (
									<BlockedPersonLine
										key={person.id}
										name={person.name}
										avatar={personAvatar(person.id, person.avatar)}
										onRemove={() =>
											update({
												blockedPeople: settings.blockedPeople.filter(
													item => item.id !== person.id,
												),
											})
										}
									/>
								))}
							</View>
						</View>
					) : null}

					{search && servers.length > 0 ? (
						<View style={styles.group}>
							<Text variant="body-xs/semibold" color="text-muted">
								SERVERS
							</Text>
							<View style={styles.card}>
								{servers.map(server => (
									<BlockedServerLine
										key={server.id}
										name={server.name}
										members={server.members}
										icon={serverIconUrl(server.id, server.icon)}
										onAdd={() => addServer(server)}
									/>
								))}
							</View>
						</View>
					) : null}

					{search && people.length > 0 ? (
						<View style={styles.group}>
							<Text variant="body-xs/semibold" color="text-muted">
								MEMBERS
							</Text>
							<View style={styles.card}>
								{people.map(user => (
									<BlockedPersonLine
										key={user.id}
										name={user.name}
										handle={user.handle}
										avatar={personAvatar(user.id, user.avatar)}
										onAdd={() => addPerson(user)}
									/>
								))}
							</View>
						</View>
					) : null}

					{search && servers.length === 0 && people.length === 0 ? (
						<Text variant="body-sm/medium" color="text-muted">
							No server or member by that name is on this phone yet. A server
							shows up here once it is in your server list, and a member once
							you have seen them in a server.
						</Text>
					) : null}

					{!search && empty ? (
						<Text variant="body-sm/medium" color="text-muted">
							Search for a server or a member above, then tap + to leave it out.
						</Text>
					) : null}
				</View>
			</ScrollView>
		</Page>
	)
}

export default function SettingsComponent({
	api,
}: {
	api: PluginApi<{ jsonStorage: Settings }>
}) {
	if (api?.jsonStorage) bind(api.jsonStorage)
	const settings = useSettings()
	const [blacklist, setBlacklist] = useState(false)

	// The blacklist is a page of its own: it can grow to every server on the
	// phone, and a list that long belongs on a screen that scrolls.
	if (blacklist) {
		return (
			<BlacklistPage settings={settings} onBack={() => setBlacklist(false)} />
		)
	}

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableSwitchRow
						icon={icon ? <TableRowAssetIcon name={icon} /> : undefined}
						label="Role Text Color"
						subLabel="Message text takes the colour of its author's top role."
						value={Boolean(settings.enabled)}
						onValueChange={value => update({ enabled: value })}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						subLabel="Puts the plugin's recent lines on the clipboard"
						onPress={copyLog}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={
							blockIcon ? <TableRowAssetIcon name={blockIcon} /> : undefined
						}
						label="Blacklist"
						subLabel={blacklistLabel(settings)}
						onPress={() => setBlacklist(true)}
					/>
				</TableRowGroup>
			</Stack>
		</Page>
	)
}

const styles: Record<string, any> = {
	page: { gap: 20, paddingBottom: 24 },
	group: { gap: 8 },
	card: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 14,
		gap: 4,
	},
	note: {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		borderRadius: 12,
		padding: 14,
	},
	search: {
		color: '#f2f3f5',
		backgroundColor: 'rgba(255, 255, 255, 0.08)',
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 15,
	},
	personRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingVertical: 7,
	},
	personAvatar: { width: 34, height: 34, borderRadius: 17 },
	personInitial: {
		backgroundColor: '#5865F2',
		alignItems: 'center',
		justifyContent: 'center',
	},
	personInitialText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
	personText: { flex: 1, gap: 1 },
	personRemove: { paddingHorizontal: 6, paddingVertical: 2 },
	personRemoveText: { color: '#949ba4', fontSize: 14, fontWeight: '700' },
	personAdd: {
		width: 28,
		height: 28,
		borderRadius: 14,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(88, 101, 242, 0.22)',
	},
	personAddText: { color: '#a9b2ff', fontSize: 17, fontWeight: '700' },
	serverAvatar: { width: 34, height: 34, borderRadius: 11 },
}
