/*
 * Part of Test, free software under the GNU General Public License, version 3 or
 * later. See the LICENSE file at the repository root.
 *
 * The plugin's page, drawn with Discord's own settings rows: what is drawn in
 * chat, what may be sent, and the log. Controls only.
 */

import { Design, Page, React, ScrollView } from './runtime'
import { copyLog } from './log'
import { DEFAULTS, settings, update } from './store'
import type { Hyperlink, Settings } from './store'

function Row({
	label,
	value,
	onValueChange,
}: {
	label: string
	value: boolean
	onValueChange: (value: boolean) => void
}) {
	return React.createElement(Design.TableSwitchRow, { label, value, onValueChange })
}

export default function SettingsComponent({ api }: { api: any }) {
	const stored = api?.jsonStorage?.use?.((value: any) => value) ?? null
	const current: Settings = { ...DEFAULTS, ...(stored ?? settings()) }
	const set = (patch: Partial<Settings>) => update(patch)

	return React.createElement(
		Page,
		null,
		React.createElement(
			ScrollView,
			null,
			React.createElement(
				Design.Stack,
				{ spacing: 24 },
				React.createElement(
					Design.TableRowGroup,
					{ title: 'In chat' },
					React.createElement(Row, {
						label: 'Emojis',
						value: current.emojis,
						onValueChange: (emojis: boolean) => set({ emojis }),
					}),
					React.createElement(Row, {
						label: 'Stickers',
						value: current.stickers,
						onValueChange: (stickers: boolean) => set({ stickers }),
					}),
				),
				React.createElement(
					Design.TableRowGroup,
					{ title: 'Sending' },
					React.createElement(Row, {
						label: 'Send emojis without Nitro',
						value: current.sendEmojis,
						onValueChange: (sendEmojis: boolean) => set({ sendEmojis }),
					}),
					React.createElement(Row, {
						label: 'Send stickers without Nitro',
						value: current.sendStickers,
						onValueChange: (sendStickers: boolean) => set({ sendStickers }),
					}),
					React.createElement(
						Design.TableRadioGroup,
						{
							defaultValue: current.hyperlink,
							onChange: (hyperlink: Hyperlink) => set({ hyperlink }),
						},
						React.createElement(Design.TableRadioRow, { label: 'Link with its name', value: 'name' }),
						React.createElement(Design.TableRadioRow, { label: 'Plain link', value: 'plain' }),
						React.createElement(Design.TableRadioRow, { label: 'Invisible link', value: 'invisible' }),
					),
				),
				React.createElement(
					Design.TableRowGroup,
					null,
					React.createElement(Design.TableRow, { label: 'Copy log', onPress: copyLog }),
				),
			),
		),
	)
}
