/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The page: log in, paste the link back, see the state, stop it. Four things,
 * in the app's own settings rows, so it looks like the rest of Discord.
 */
import { Design, Page, React, TableRowAssetIcon } from './runtime'
import { copyLog, readClipboard, toast } from './log'
import { beginLogin, completeLogin, startSession, stop, useRuntime } from './session'
import { bind, useSettings } from './store'

const { Button, Stack, TableRow, TableRowGroup, TextField } = Design

export default function SettingsComponent({ api }: any) {
	if (api?.jsonStorage) bind(api.jsonStorage)

	const saved = useSettings()
	const runtime = useRuntime()
	const [link, setLink] = React.useState('')
	const [busy, setBusy] = React.useState(false)

	const connect = async () => {
		if (busy) return
		setBusy(true)
		try {
			const pasted = link.trim() || (await readClipboard())
			if (!pasted) {
				toast('Paste the link first.')
				return
			}
			if (await completeLogin(pasted)) setLink('')
		} finally {
			setBusy(false)
		}
	}

	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="EyeIcon" />}
						label="Log in"
						subLabel="Opens Discord's authorize page"
						onPress={beginLogin}
					/>
				</TableRowGroup>

				<Stack spacing={12}>
					<TextField
						value={link}
						onChange={setLink}
						placeholder="Paste the link from the address bar"
					/>
					<Button
						text="Connect"
						size="md"
						variant="primary"
						disabled={busy}
						loading={busy}
						onPress={connect}
					/>
				</Stack>

				<TableRowGroup>
					<TableRow label="Status" subLabel={runtime.text} />
					<TableRow
						label={saved.paused || !saved.sessionToken ? 'Start' : 'Stop'}
						variant={saved.paused || !saved.sessionToken ? 'default' : 'danger'}
						disabled={!saved.accessToken}
						onPress={saved.paused || !saved.sessionToken ? startSession : stop}
					/>
				</TableRowGroup>

				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						onPress={copyLog}
					/>
				</TableRowGroup>
			</Stack>
		</Page>
	)
}
