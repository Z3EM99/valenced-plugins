import { Design } from '@valenced/discord/design'
import { Stores, getStore } from '@valenced/discord/flux'
import { patchGuildStates, patchMentionTotal, patchStore } from './patches'

interface Settings {
	enabled: boolean
	hideUnreadDot: boolean
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: { enabled: true, hideUnreadDot: false } },

	start({ cleanup, jsonStorage, logger }) {
		const mentionOn = () => jsonStorage.cache?.enabled ?? true
		const unreadOn = () => jsonStorage.cache?.hideUnreadDot ?? false
		const isOn = (name: string) =>
			/mention/i.test(name) ? mentionOn() : unreadOn()

		const log = (message: string) => logger.log(message)

		// Order matters: the total is patched before the guild-state map, so it can
		// still read the real counts it has to subtract.
		const patch = (store: any, name: string) => {
			patchStore(store, name, cleanup, isOn, log)
			patchMentionTotal(store, name, cleanup, mentionOn, log)
			patchGuildStates(store, name, cleanup, mentionOn, unreadOn, log)
		}

		for (const name of ['ReadStateStore', 'GuildReadStateStore']) {
			const store = (Stores as any)[name]
			if (store) {
				patch(store, name)
				continue
			}
			cleanup(
				getStore<any>(name, store => {
					if (store) patch(store, name)
				}),
			)
		}

		logger.log('Muted Folder Mentions started')
	},

	SettingsComponent({ api }) {
		const { TableRowGroup, TableSwitchRow } = Design
		const settings = api.jsonStorage.use()

		const set = (enabled: boolean, hideUnreadDot: boolean) =>
			api.jsonStorage.set({ enabled, hideUnreadDot })

		return (
			<TableRowGroup title="Muted Folder Mentions">
				<TableSwitchRow
					label="Hide mention count"
					subLabel="Muted servers inside a folder stop showing a mention number"
					value={settings?.enabled ?? true}
					onValueChange={value => set(value, settings?.hideUnreadDot ?? false)}
				/>
				<TableSwitchRow
					label="Also hide the unread dot"
					subLabel="Same servers stop showing the plain unread dot too"
					value={settings?.hideUnreadDot ?? false}
					onValueChange={value => set(settings?.enabled ?? true, value)}
				/>
			</TableRowGroup>
		)
	},
})
