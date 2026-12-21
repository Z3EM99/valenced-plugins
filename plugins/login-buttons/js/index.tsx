import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { React, ReactNative } from '@valenced/react'
import { insteadJSX } from '@valenced/react/jsx-runtime'
import { WELCOME_PATH } from './config'
import { copyLog, log, noteError } from './log'
import { LoginPills } from './pills'

/**
 * Two buttons on Discord's first sign-in screen: Plugins and Recovery.
 *
 * The screen is found by its module path and wrapped, never replaced. The
 * buttons are laid over it in their own view, so a failure here costs the two
 * buttons and leaves the sign-in screen exactly as Discord draws it.
 *
 * The plugin's own settings page holds one thing: Copy log.
 */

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
	start(api: any) {
		const { cleanup, unscoped } = api
		const hidden = unscoped?.hidden
		// Valenced hands dependents its own Plugins page, the one its settings
		// show, through the plugin settings API. It is the real thing: search,
		// filters, sort, cards and the options sheet. Its absence only costs the
		// panel that page, never the list.
		const pluginsPage = api?.pluginSettings?.PluginsPage
		log(
			`Login Buttons started${hidden ? ', Developer Mode available' : ', no Developer Mode'}`,
		)

		let patched = false

		const stopLooking = getModuleWithImportedPath(WELCOME_PATH, (found: any) => {
			if (patched) return
			try {
				const Screen =
					typeof found === 'function'
						? found
						: (found?.default ?? found?.Welcome)

				if (typeof Screen !== 'function') {
					log('the welcome screen module loaded but held no component')
					return
				}

				if ((Screen as any).prototype?.isReactComponent) {
					log('the welcome screen is a class component; left alone')
					return
				}

				if (typeof insteadJSX !== 'function') {
					log('this build has no JSX patcher, so the screen is left alone')
					return
				}

				// The screen renders itself as Discord draws it, and the buttons ride
				// on top in a sibling view. Calling it directly keeps its hooks where
				// they were; the wrapper is the component React sees.
				const Wrapped = (props: any) => {
					const tree = Screen(props)
					if (!tree) return tree
					return React.createElement(
						ReactNative.View,
						{ style: { flex: 1 } },
						tree,
						React.createElement(LoginPills, {
							key: 'login-buttons',
							hidden,
							pluginsPage,
						}),
					)
				}

				const unpatch = insteadJSX(Screen, ([, props, key]: any[], jsx: any) =>
					jsx(Wrapped, props ?? {}, key),
				)

				patched = true
				cleanup(() => unpatch?.())
				log('watching the login screen')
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
