/*
 * Part of Platform Spoof, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Text as RNText, View } from 'react-native'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { DefaultPlatform } from '.'
import type { PluginApi } from '@valenced/plugins/types'
import type { Platform, Settings } from '.'

/**
 * Valenced evaluates the plugin script at the preInit stage, where `components`
 * and `discord.design` are not up yet, so they are read when the screen draws.
 * The components are used as they come: TableRadioGroup keeps only its own
 * TableRadioRow children, so a wrapper around a row is dropped and the list
 * draws empty.
 */
const design = () => (valenced as any).discord.design.Design
const pageComponent = () => (valenced as any).components.Page

const PlatformRows: Record<
	Platform,
	{ label: string; subLabel: string; icon: string }
> = {
	off: {
		label: 'Off',
		subLabel: 'Default mobile status',
		icon: 'MobilePhoneIcon',
	},
	desktop: {
		label: 'Desktop (Windows)',
		subLabel: 'Shows Desktop client icon',
		icon: 'ScreenIcon',
	},
	web: {
		label: 'Web / Browser (Chrome)',
		subLabel: 'Shows Browser icon',
		icon: 'GlobeEarthIcon',
	},
	meta: {
		label: 'Meta Quest / VR',
		subLabel: 'Shows VR Icon',
		icon: 'VrHeadsetIcon',
	},
	console: {
		label: 'Console (PlayStation)',
		subLabel: 'Shows PlayStation icon',
		icon: 'ic_playstation_device_ps5_32px',
	},
}

type Props = { api: PluginApi<{ jsonStorage: Settings }> }

export default function SettingsComponent(props: Props) {
	// A settings screen that throws takes the whole plugin row down with it, so
	// the screen draws a plain message instead of letting the error escape.
	try {
		return <Screen {...props} />
	} catch (error) {
		return (
			<View style={{ padding: 16 }}>
				<RNText>Platform Spoof</RNText>
				<RNText>The settings screen could not be drawn: {String(error)}</RNText>
			</View>
		)
	}
}

function Screen({ api }: Props) {
	const Page = pageComponent()
	const { Card, Stack, Text, TableRadioGroup, TableRadioRow } = design()

	const { platform = DefaultPlatform } = api.jsonStorage.use() ?? {}

	function select(value: Platform) {
		if (value === platform) return
		api.jsonStorage.set({ platform: value })
	}

	return (
		<Page>
			<Card>
				<Stack spacing={4}>
					<Text variant="text-md/bold" color="text-feedback-warning">
						Use at your own risk
					</Text>
					<Text variant="text-sm/medium" color="text-muted">
						This spoofs your Discord gateway IDENTIFY payload, which is against
						Discord's Terms of Service. Your account could be actioned for using
						this.
					</Text>
				</Stack>
			</Card>
			<TableRadioGroup
				title="Select a platform to spoof"
				value={platform}
				onChange={select}
			>
				{(Object.keys(PlatformRows) as Platform[]).map(value => (
					<TableRadioRow
						key={value}
						value={value}
						label={PlatformRows[value].label}
						subLabel={PlatformRows[value].subLabel}
						icon={<TableRowAssetIcon name={PlatformRows[value].icon} />}
					/>
				))}
			</TableRadioGroup>
			<Text variant="text-sm/medium" color="text-muted">
				Takes effect the next time the app connects to Discord, so restart it
				after picking a platform. The plugin never reconnects on its own.
			</Text>
		</Page>
	)
}
