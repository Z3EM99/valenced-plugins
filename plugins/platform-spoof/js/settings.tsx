/*
 * Part of Platform Spoof, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { useEffect, useState } from 'react'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	DefaultPlatform,
	forceIdentify,
	hasIdentified,
	isSessionReady,
	onIdentify,
} from '.'
import type { PluginApi } from '@valenced/plugins/types'
import type { ReactElement, ReactNode } from 'react'
import type { Platform, Settings } from '.'

/**
 * Valenced evaluates the plugin script at the preInit stage, where `components`
 * and `discord.design` are not up yet and reading them throws, so every design
 * component is resolved when the screen draws.
 */
const design = () => (valenced as any).discord.design.Design

const Page = (props: { children?: ReactNode }): ReactElement => {
	const Real = (valenced as any).components.Page
	return <Real {...props} />
}

const Card = (props: any) => {
	const Real = design().Card
	return <Real {...props} />
}

const Stack = (props: any) => {
	const Real = design().Stack
	return <Real {...props} />
}

const Text = (props: any) => {
	const Real = design().Text
	return <Real {...props} />
}

const TableRadioGroup = (props: any) => {
	const Real = design().TableRadioGroup
	return <Real {...props} />
}

const TableRadioRow = (props: any) => {
	const Real = design().TableRadioRow
	return <Real {...props} />
}

/** Give up on the status line if the gateway hasn't come back by then. */
const ReconnectTimeoutMs = 20_000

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

function useReconnectStatus() {
	const [status, setStatus] = useState('')

	useEffect(() => {
		let interval: ReturnType<typeof setInterval> | undefined

		const track = () => {
			clearInterval(interval)
			setStatus('Updating...')
			const start = Date.now()
			interval = setInterval(() => {
				const elapsed = Date.now() - start
				if (isSessionReady()) {
					setStatus(`Updated in ${(elapsed / 1000).toFixed(1)}s`)
				} else if (elapsed > ReconnectTimeoutMs) {
					setStatus('Still reconnecting...')
				} else return
				clearInterval(interval)
			}, 300)
		}

		const unsubscribe = onIdentify(track)
		if (hasIdentified()) track()

		return () => {
			unsubscribe()
			clearInterval(interval)
		}
	}, [])

	return status
}

export default function SettingsComponent(props: Props) {
	// A settings screen that throws takes the whole plugin row down with it, so
	// the screen draws a plain message instead of letting the error escape.
	try {
		return <Screen {...props} />
	} catch (error) {
		return (
			<Page>
				<Card>
					<Stack spacing={4}>
						<Text variant="text-md/semibold" color="text-default">
							Platform Spoof
						</Text>
						<Text variant="text-sm/medium" color="text-muted">
							The settings screen could not be drawn: {String(error)}
						</Text>
					</Stack>
				</Card>
			</Page>
		)
	}
}

function Screen({ api }: Props) {
	const { platform = DefaultPlatform } = api.jsonStorage.use() ?? {}
	const status = useReconnectStatus()

	function select(value: Platform) {
		if (value === platform) return
		api.jsonStorage.set({ platform: value })
		forceIdentify()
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
			{status ? (
				<Text variant="text-sm/medium" color="text-muted">
					{status}
				</Text>
			) : null}
		</Page>
	)
}
