import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { React, ReactNative } from '@valenced/react'
import { insteadJSX } from '@valenced/react/jsx-runtime'
import { WELCOME_PATH } from './config'
import { copyLog, log, noteError } from './log'
import { Probe } from './probe'

/**
 * Login Look, test build.
 *
 * It changes nothing about how the sign-in screen looks. It stands in front of
 * Discord's sign-in screen and reports what it can reach from there: the
 * screen's own navigation, so our own Register and Log In could open the real
 * sign-in screens, and the phone's photo picker, for a picture from the
 * gallery. The panel on the screen copies the lines.
 */

const { Stack, TableRow, TableRowGroup } = Design

function TestPage() {
	return (
		<Page>
			<Stack spacing={24}>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="CopyIcon" />}
						label="Copy log"
						onPress={copyLog}
						subLabel="Puts the test lines on the clipboard"
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableRow
						icon={<TableRowAssetIcon name="InformationIcon" />}
						label="Test build"
						subLabel="This version only reports what it can reach on the sign-in screen. Nothing is drawn over it yet."
					/>
				</TableRowGroup>
			</Stack>
		</Page>
	)
}

export default plugin({
	start(api: any) {
		const { cleanup } = api
		let patched = false
		log('Login Look test build started')

		const stopLooking = getModuleWithImportedPath(WELCOME_PATH, (found: any) => {
			if (patched) return
			try {
				const Screen =
					typeof found === 'function'
						? found
						: (found?.default ?? found?.Welcome)

				if (typeof Screen !== 'function') {
					log('the welcome module loaded but held no component')
					return
				}

				if ((Screen as any).prototype?.isReactComponent) {
					log('the welcome screen is a class component; left alone')
					return
				}

				if (typeof insteadJSX !== 'function') {
					log('this build has no JSX patcher')
					return
				}

				log(
					`welcome screen found; module keys: ${Object.keys(found ?? {}).join(',') || '(none)'}`,
				)

				// Discord's screen renders exactly as it draws itself. The probe rides
				// beside it in a sibling view, so a failure costs the panel and nothing
				// else.
				const Wrapped = (props: any) => {
					const tree = Screen(props)
					if (!tree) return tree
					return React.createElement(
						ReactNative.View,
						{ style: { flex: 1 } },
						tree,
						React.createElement(Probe, {
							key: 'login-look-probe',
							nav: props?.navigation,
						}),
					)
				}

				const unpatch = insteadJSX(Screen, ([, props, key]: any[], jsx: any) =>
					jsx(Wrapped, props ?? {}, key),
				)

				patched = true
				cleanup(() => unpatch?.())
				log('watching the sign-in screen')
			} catch (error) {
				noteError('patch', error)
			}
		})

		cleanup(() => stopLooking?.())
	},

	SettingsComponent() {
		return <TestPage />
	},
})
