/*
 * Silent Edit, a port of "Silent Edit" by coder.gg (https://github.com/il1ll/ValencedPlugins).
 * Copyright (C) coder.gg. Changed for the combined Silent plugin.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. It is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details, in the LICENSE file at the repository root.
 */
import { ToastActionCreators } from '@valenced/discord/actions'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { log, noteError } from '../log'

type Cleanup = (...fns: Array<() => unknown>) => unknown

interface RestApi {
	get(request: {
		url: string
		query?: Record<string, unknown>
	}): Promise<{ body?: unknown }>
	post(request: { url: string; body?: unknown }): Promise<unknown>
	del(request: { url: string }): Promise<unknown>
}

function restApi(): RestApi | undefined {
	try {
		return (
			lookupModule(
				withProps<any>('getAPIBaseURL', 'get', 'post', 'del'),
			) as RestApi[]
		)?.[0]
	} catch {
		return undefined
	}
}

async function silentEdit(
	channelId: string,
	messageId: string,
	request: any,
): Promise<unknown> {
	const rest = restApi()
	if (!rest) throw new Error('Discord API module not found')

	const found = await rest.get({
		url: `/channels/${channelId}/messages`,
		query: { limit: 1, around: messageId },
	})
	const messages = Array.isArray(found?.body) ? (found.body as any[]) : []
	const message = messages.find(item => item?.id === messageId)
	if (!message) return false

	let content: string =
		typeof request?.content === 'string' ? request.content : ''

	// Uploaded files travel as ".filename <name>" in the content of a re-send.
	const pattern = /\.filename\s+(\S+)/g
	const files = [...content.matchAll(pattern)].slice(0, 10)
	let attachments: any[] | undefined
	if (files.length > 0) {
		attachments = files.map((match, index) => {
			const uploaded = match[1] ?? ''
			return {
				id: String(index),
				filename: uploaded.split('/').pop() || 'image.png',
				uploaded_filename: uploaded,
			}
		})
		content = content.replace(pattern, '').trim()
	}

	const body: any = {
		content,
		nonce: messageId,
		tts: false,
		flags: message.flags ?? 0,
		mobile_network_type: 'wifi',
	}
	if (attachments) body.attachments = attachments

	if (message.message_reference) {
		body.message_reference = {
			message_id: message.message_reference.message_id,
			channel_id: message.message_reference.channel_id,
			guild_id: message.message_reference.guild_id,
		}
		const repliedUser = message.referenced_message?.author?.id
		const hadPing = repliedUser
			? (message.mentions ?? []).some((user: any) => user?.id === repliedUser)
			: false
		body.allowed_mentions = {
			replied_user: hadPing,
			parse: ['users', 'roles', 'everyone'],
		}
	}

	const sent = await rest.post({ url: `/channels/${channelId}/messages`, body })
	await rest.del({ url: `/channels/${channelId}/messages/${messageId}` })
	log('edit: replaced a message without the (edited) mark')
	return sent
}

export function installSilentEdit(cleanup: Cleanup, on: () => boolean): void {
	cleanup(
		getModules(withProps<any>('editMessage'), (MessageActions: any) => {
			if (typeof MessageActions?.editMessage !== 'function') return
			cleanup(
				instead(
					MessageActions,
					'editMessage',
					function (
						this: unknown,
						args: any[],
						original: (...a: any[]) => any,
					) {
						if (!on()) return original.apply(MessageActions, args)

						const [channelId, messageId, request] = args
						return silentEdit(channelId, messageId, request)
							.then(result =>
								result ? result : original.apply(MessageActions, args),
							)
							.catch((error: any) => {
								noteError('edit', error)
								try {
									ToastActionCreators.open('SILENT_EDIT', {
										text: `Error: ${error?.body?.message || error?.message || String(error)}`,
										variant: 'critical',
									})
								} catch {}
								return original.apply(MessageActions, args)
							})
					},
				),
			)
		}),
	)
}
