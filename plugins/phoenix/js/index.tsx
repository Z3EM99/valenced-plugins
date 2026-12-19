import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { insteadJSX } from '@valenced/react/jsx-runtime'
import { copyLog, log, noteError } from './log'
import PhoenixPage from './page'

/**
 * Discord's own Settings > Phoenix page, replaced where it renders.
 *
 * The page is found by its module path rather than by guessing at exports, so
 * the plugin never touches another settings screen. The call to action on that
 * page - Get Early Access, Get Nitro - is gone with it: the page now offers the
 * APK and the way into it.
 *
 * The plugin's own settings page holds one thing: Copy log.
 */

const SCREEN_PATH =
	'modules/user_settings/phoenix_launch/native/PhoenixSettingsScreen.tsx'

const { Stack, TableRow, TableRowGroup } = Design

function CopyLogPage() {
	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						onPress={copyLog}
						subLabel="Puts the plugin's recent lines on the clipboard"
					/>
				</TableRowGroup>
			</Stack>
		</Page>
	)
}

export default plugin({
	start({ cleanup }) {
		log('Phoenix started')

		const stopLooking = getModuleWithImportedPath(SCREEN_PATH, (found: any) => {
			try {
				const Screen =
					typeof found === 'function'
						? found
						: (found?.default ?? found?.PhoenixSettingsScreen)

				if (typeof Screen !== 'function') {
					log('the Phoenix page module loaded but held no component')
					return
				}

				if (typeof insteadJSX !== 'function') {
					log('this build has no JSX patcher, so the page is left alone')
					return
				}

				const unpatch = insteadJSX(
					Screen,
					([, props, key]: any[], jsx: any) => jsx(PhoenixPage, props ?? {}, key),
				)
				cleanup(() => unpatch?.())
				log('replaced the Phoenix page')
			} catch (error) {
				noteError('patch', error)
			}
		})

		cleanup(() => stopLooking?.())
	},

	SettingsComponent() {
		return <CopyLogPage />
	},
})
