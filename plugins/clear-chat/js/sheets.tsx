import { lookupModule } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { beforeJSX } from '@valenced/react/jsx-runtime'

type Cleanup = (fn: () => void) => void
type Log = (message: string) => void

/** A sheet was just opened for this DM, so the next action sheet drawn is its menu. */
let sheetChannel: { id: string; at: number } | null = null
/** A message was just long-pressed, so the next action sheet drawn is its menu. */
let sheetMessage: { channelId: string; messageId: string; at: number } | null = null

const FRESH_MS = 5000
const isFresh = (value: { at: number } | null) =>
	value != null && Date.now() - value.at < FRESH_MS

/** Remembers which conversation and which message the open sheet belongs to. */
export function watchOpeners(cleanup: Cleanup, log: Log) {
	try {
		const mod: any = lookupModule(withName('ChannelLongPressActionSheet'))
		if (mod?.default) {
			cleanup(
				instead(mod, 'default', (args, original) => {
					const props = args[0]
					if (props?.channelId) {
						sheetChannel = { id: String(props.channelId), at: Date.now() }
					}
					return original.apply(this, args)
				}),
			)
			log('ChannelLongPressActionSheet: watching the DM menu')
		} else {
			log('ChannelLongPressActionSheet: not found')
		}
	} catch (error) {
		log(`could not watch ChannelLongPressActionSheet: ${String(error)}`)
	}

	try {
		const mod: any = lookupModule(withProps('showLongPressMessageActionSheet'))
		if (mod?.showLongPressMessageActionSheet) {
			cleanup(
				instead(mod, 'showLongPressMessageActionSheet', (args, original) => {
					const arg = args[0]
					const channelId = String(
						arg?.channelId ?? arg?.channel?.id ?? arg?.message?.channelId ?? '',
					)
					const messageId = String(arg?.messageId ?? arg?.message?.id ?? '')
					if (channelId) {
						sheetMessage = { channelId, messageId, at: Date.now() }
					}
					return original.apply(this, args)
				}),
			)
			log('showLongPressMessageActionSheet: watching the message menu')
		} else {
			log('showLongPressMessageActionSheet: not found')
		}
	} catch (error) {
		log(`could not watch showLongPressMessageActionSheet: ${String(error)}`)
	}
}

/**
 * Adds the two rows to Discord's own action sheets.
 *
 * The rows are appended as their own section when the sheet that is being drawn
 * belongs to the conversation or the message that was just long-pressed. If the
 * app's ActionSheet cannot be found, nothing is added and the settings page keeps
 * the same two actions working.
 */
export function injectRows(
	cleanup: Cleanup,
	log: Log,
	handlers: { onClear: (channelId: string) => void; onSelect: (channelId: string, messageId: string) => void },
) {
	let sheetModule: any = null
	try {
		sheetModule = lookupModule(withProps('ActionSheet', 'ActionSheetRow'))
	} catch {
		sheetModule = null
	}

	const Sheet = sheetModule?.ActionSheet
	const Row = sheetModule?.ActionSheetRow
	if (!Sheet || !Row) {
		log('ActionSheet: not found, so the menu rows are skipped')
		return
	}
	const Group = Row.Group ?? Row.ActionSheetRow?.Group

	try {
		cleanup(
			beforeJSX(Sheet, (args: any[]) => {
				const props = args?.[1]
				if (!props || props.__z3emRows) return args

				const channel = isFresh(sheetChannel) ? sheetChannel : null
				const message = isFresh(sheetMessage) ? sheetMessage : null
				if (!channel && !message) return args

				const rows: any[] = []
				if (channel) {
					rows.push(
						<Row
							key="z3em-clear"
							variant="danger"
							label="Clear chat"
							onPress={() => handlers.onClear(channel.id)}
						/>,
					)
				}
				if (message) {
					rows.push(
						<Row
							key="z3em-select"
							label="Select messages"
							onPress={() => handlers.onSelect(message.channelId, message.messageId)}
						/>,
					)
				}
				if (!rows.length) return args

				const existing = Array.isArray(props.children)
					? props.children
					: props.children
						? [props.children]
						: []
				const group = Group ? (
					<Group key="z3em-actions" hasIcons={false}>
						{rows}
					</Group>
				) : (
					rows[0]
				)

				props.children = [...existing, group]
				props.__z3emRows = true
				return args
			}),
		)
		log('ActionSheet: Clear chat and Select messages are added to the menus')
	} catch (error) {
		log(`could not patch ActionSheet: ${String(error)}`)
	}
}
