/*
 * Silent Delete, from Loki-vtx's SilentDelete (https://github.com/Loki-vtx/Valnced-Plugins,
 * plugin dev.loki-vtx.SilentDelete 1.0.2). Copyright (C) Loki-vtx.
 * Changed for the combined Silent plugin.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. It is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details, in the LICENSE file at the repository root.
 *
 * A delete a message logger does not see as a delete: a placeholder goes up
 * first with the same nonce and with its notifications suppressed, the
 * placeholder is deleted, and only then the real message goes. The logger is
 * left holding the placeholder, which is empty.
 */
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Stores } from '@valenced/discord/flux'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { createElement } from 'react'
import { log, noteError } from '../log'

type Cleanup = (...fns: Array<() => unknown>) => unknown
type Any = Record<string, any>

/** Discord's own flag for a message that pings nobody. */
const SUPPRESS_NOTIFICATIONS = 4096
/** What the placeholder says; nothing, drawn as a space so it still sends. */
const PLACEHOLDER = '** **'
/** Long enough for the placeholder to be there before it is taken back. */
const PLACEHOLDER_LIFE = 200
/** Between the two deletes, so the logger has settled on the placeholder. */
const BETWEEN_DELETES = 100

const ACTION_SHEET =
	'modules/action_sheet/native/ActionSheetActionCreators.tsx'
const LONG_PRESS =
	'modules/messages/native/long_press/LongPressMessageActionSheet.tsx'

interface Captured {
	message: Any
	channelId: string
}

let captured: Captured | null = null

const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms))

function currentUserId(): string | undefined {
	try {
		return (Stores as Any)?.UserStore?.getCurrentUser?.()?.id
	} catch {
		return undefined
	}
}

function closeSheet(): void {
	try {
		;(ActionSheetActionCreators as Any)?.hideActionSheet?.()
	} catch {
		// Nothing open.
	}
}

/** Discord's request helper, the one every message send already goes through. */
function requestHelper(): Any | undefined {
	try {
		const [found] = lookupModule(
			withProps('getAPIBaseURL', 'get', 'post'),
		) as Any[]
		return found
	} catch {
		return undefined
	}
}

async function call(method: string, url: string, body?: unknown): Promise<Any> {
	const helper = requestHelper()
	if (!helper) throw new Error('the request helper is not there yet')
	const reply = await helper[method]({
		url,
		...(body === undefined ? {} : { body }),
		oldFormErrors: true,
		rejectWithError: false,
	})
	if (!reply?.ok) {
		throw new Error(`request failed (${reply?.status ?? 'no reply'})`)
	}
	return reply
}

/** The placeholder, then the real delete. */
async function deleteQuietly(channelId: string, messageId: string): Promise<void> {
	try {
		const placeholder = await call('post', `/channels/${channelId}/messages`, {
			content: PLACEHOLDER,
			flags: SUPPRESS_NOTIFICATIONS,
			mobile_network_type: 'unknown',
			nonce: messageId,
			tts: false,
		})

		await wait(PLACEHOLDER_LIFE)
		await call('del', `/channels/${channelId}/messages/${placeholder.body.id}`)
		await wait(BETWEEN_DELETES)
		await call('del', `/channels/${channelId}/messages/${messageId}`)

		log('delete: a message went without the logger seeing it')
	} catch (error) {
		noteError('delete', error)
	}
}

/** Watches the long press so the message is known when the sheet is built. */
function patchCapture(cleanup: Cleanup): void {
	try {
		cleanup(
			getModuleWithImportedPath(ACTION_SHEET, (module: Any) => {
				const host = module?.default ?? module
				if (typeof host?.openLazy !== 'function') return

				cleanup(
					instead(host, 'openLazy', function (
						this: unknown,
						args: unknown[],
						original: (...params: unknown[]) => unknown,
					) {
						try {
							const [, name, options] = (args ?? []) as Any[]
							const message =
								name === 'MessageLongPressActionSheet'
									? options?.message
									: null
							captured =
								message &&
								message.state === 'SENT' &&
								message.author?.id === currentUserId()
									? {
											message,
											channelId:
												options?.channel?.id ?? message.channel_id,
										}
									: null
						} catch (error) {
							noteError('delete capture', error)
						}
						return Reflect.apply(original, this, args)
					}),
				)
			}),
		)
	} catch (error) {
		noteError('delete action sheet', error)
	}
}

function isDanger(node: Any): boolean {
	return node?.props?.variant === 'danger'
}

/** The row of destructive actions in the sheet, wherever it is in the tree. */
function dangerRow(tree: Any): Any[] | null {
	if (!tree || typeof tree !== 'object') return null
	if (Array.isArray(tree)) {
		if (tree.some(isDanger)) return tree
		for (const child of tree) {
			const found = dangerRow(child)
			if (found) return found
		}
		return null
	}
	return dangerRow(tree?.props?.children)
}

/** Adds Silent Delete beside Discord's own Delete. */
function withRow(tree: Any, row: Any): Any {
	const siblings = dangerRow(tree)
	if (!siblings) return tree

	const at = siblings.findIndex(isDanger)
	const existing = siblings[at]
	const kind = existing?.type
	if (!kind) return tree

	siblings.splice(
		at,
		0,
		createElement(kind, {
			key: 'silent-delete',
			label: 'Silent Delete',
			variant: 'danger',
			icon: existing?.props?.icon,
			onPress: () => {
				closeSheet()
				if (row) void deleteQuietly(row.channelId, row.message.id)
			},
		}),
	)

	return tree
}

/** Puts the row into the long-press sheet while the switch is on. */
function patchSheet(cleanup: Cleanup, on: () => boolean): void {
	try {
		cleanup(
			getModuleWithImportedPath(LONG_PRESS, (module: Any) => {
				const Original = module?.default
				if (typeof Original !== 'function') return

				function Wrapped(props: Any) {
					const tree = Original(props)
					try {
						if (!on() || !captured) return tree
						return withRow(tree, captured)
					} catch (error) {
						noteError('delete row', error)
						return tree
					}
				}

				module.default = Wrapped
				return () => {
					if (module.default === Wrapped) module.default = Original
				}
			}),
		)
	} catch (error) {
		noteError('delete long press', error)
	}
}

export function installSilentDelete(cleanup: Cleanup, on: () => boolean): void {
	patchCapture(cleanup)
	patchSheet(cleanup, on)
}
