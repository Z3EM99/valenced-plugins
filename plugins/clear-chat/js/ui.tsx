import { AlertActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { messagesOf, repaint } from './hide'
import { clearChannel, hideMessages } from './storage'

type Log = (message: string) => void

/** What the select dialog currently has ticked. */
let picked: string[] = []

function design(name: string): any {
	try {
		return (Design as any)?.[name]
	} catch {
		return null
	}
}

function closeAlert(key: string) {
	try {
		const actions = AlertActionCreators as any
		actions.closeAlert?.(key)
		actions.hideAlert?.(key)
	} catch {
		/* ignore */
	}
}

function preview(message: any): string {
	try {
		const author = message?.author?.username ?? message?.author?.globalName ?? ''
		const content = String(message?.content ?? '').replace(/\s+/g, ' ').trim()
		const body = content
			? content.length > 48
				? `${content.slice(0, 48)}...`
				: content
			: '(no text)'
		return author ? `${author}: ${body}` : body
	} catch {
		return '(message)'
	}
}

/** The tick list. Renders nothing rather than throwing if the app's components are missing. */
function SelectList({ channelId, initial }: { channelId: string; initial: string[] }) {
	try {
		const Group = design('TableRowGroup')
		const CheckboxRow = design('TableCheckboxRow')
		if (!Group || !CheckboxRow) return null

		const React = (globalThis as any).valenced?.react?.React
		const [selected, setSelected] = React.useState<string[]>(initial)
		picked = selected

		const messages = messagesOf(channelId).slice(0, 25)

		return (
			<Group title="Pick the messages to hide">
				{messages.map((message: any) => {
					const id = String(message?.id ?? '')
					if (!id) return null
					return (
						<CheckboxRow
							key={id}
							label={preview(message)}
							value={selected.indexOf(id) !== -1}
							onValueChange={(on: boolean) => {
								try {
									setSelected((previous: string[]) =>
										on ? [...previous, id] : previous.filter(value => value !== id),
									)
								} catch {
									/* ignore */
								}
							}}
						/>
					)
				})}
			</Group>
		)
	} catch {
		return null
	}
}

/** Asks before hiding a whole conversation. */
export function confirmClear(channelId: string, log: Log) {
	try {
		if (!channelId) {
			log('no channel to clear')
			return
		}
		const Modal = design('AlertModal')
		const Action = design('AlertActionButton')
		if (!Modal || !Action) {
			log('alert components are missing')
			return
		}

		const key = `z3em-clear-${channelId}`
		AlertActionCreators.openAlert(
			key,
			<Modal
				title="Clear chat"
				content="Hides this whole conversation on your phone. The other person keeps their copy and nothing is sent to Discord. New messages still show up."
				actions={
					<>
						<Action
							text="Cancel"
							onPress={() => {
								closeAlert(key)
							}}
						/>
						<Action
							text="Clear"
							variant="danger"
							onPress={() => {
								try {
									clearChannel(channelId)
									repaint()
									log(`cleared ${channelId}`)
								} catch {
									/* ignore */
								}
								closeAlert(key)
							}}
						/>
					</>
				}
			/>,
		)
	} catch (error) {
		log(`could not open the clear dialog: ${String(error)}`)
	}
}

/** Opens the multi-select list and hides whatever is ticked. */
export function openSelect(channelId: string, messageId: string, log: Log) {
	try {
		if (!channelId) {
			log('no channel to select in')
			return
		}
		const Modal = design('AlertModal')
		const Action = design('AlertActionButton')
		if (!Modal || !Action) {
			log('alert components are missing')
			return
		}

		const key = `z3em-select-${channelId}`
		const initial = messageId ? [messageId] : []
		picked = initial

		AlertActionCreators.openAlert(
			key,
			<Modal
				title="Select messages"
				content={<SelectList channelId={channelId} initial={initial} />}
				actions={
					<>
						<Action
							text="Cancel"
							onPress={() => {
								closeAlert(key)
							}}
						/>
						<Action
							text="Delete for me"
							variant="danger"
							onPress={() => {
								try {
									const ids = picked.slice()
									hideMessages(channelId, ids)
									repaint()
									log(`hid ${ids.length} message(s) in ${channelId}`)
								} catch {
									/* ignore */
								}
								closeAlert(key)
							}}
						/>
					</>
				}
			/>,
		)
	} catch (error) {
		log(`could not open the select dialog: ${String(error)}`)
	}
}
