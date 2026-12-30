/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The page: log in, paste the link back, see the state, stop it. Four things,
 * in the app's own settings rows, so it looks like the rest of Discord.
 */
import { component, design, native, react } from './runtime'
import { copyLog, log } from './log'
import { beginLogin, connect, startSession, stop, useRuntime } from './session'
import { bind, useSettings } from './store'
import Tutorial from './tutorial'

// The one line that says what a closed app costs: the badge goes away and the
// login has to be made again. It sits above everything else on the page.
const warn = {
	color: '#f23f43',
	fontSize: 14,
	lineHeight: 19,
	fontWeight: '600',
	paddingHorizontal: 4,
}

export default function SettingsComponent({ api }: any) {
	// Read from the client here, not at load: before the client's init phase
	// these do not exist yet, and a page built from nothing is a dead plugin.
	const React = react()
	const Design = design() ?? {}
	const Page = component('Page')
	const TableRowAssetIcon = component('TableRowAssetIcon')
	const { Button, Stack, TableRow, TableRowGroup, TextField } = Design
	const Text = native()?.Text
	// Binding is a side effect, never part of a render: it can notify, and a
	// notify during render is a render loop.
	React.useEffect(() => {
		if (api?.jsonStorage) bind(api.jsonStorage)
	}, [api])

	const saved = useSettings()
	const runtime = useRuntime()
	const [link, setLink] = React.useState('')
	const [busy, setBusy] = React.useState(false)
	const [tutorialOpen, setTutorialOpen] = React.useState(false)

	const onConnect = async () => {
		if (busy) return
		setBusy(true)
		try {
			if (await connect(link)) setLink('')
		} finally {
			setBusy(false)
		}
	}

	return (
		<Page>
			<Stack spacing={24}>
				<Text style={warn}>
					If you close the plugin for 20 minutes, you will have to log in again.
				</Text>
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
						onPress={onConnect}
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
						label="Tutorial"
						subLabel="Watch how to connect the headset"
						onPress={() => {
							log('tutorial: open')
							setTutorialOpen(true)
						}}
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
			{tutorialOpen ? (
				<Tutorial onClose={() => setTutorialOpen(false)} />
			) : null}
		</Page>
	)
}
