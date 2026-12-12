/** The small pieces both pages draw: a themed page, a section card, a switch. */

import { useSyncExternalStore } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { paletteFor, type Palette } from './palette'
import { getSettings, subscribe } from './store'
import type { Settings } from './settings'
import type { ReactNode } from 'react'

/** The settings, re-rendered whenever a page changes them. */
export function useSettings(): Settings {
	return useSyncExternalStore(subscribe, getSettings, getSettings)
}

export function Section({
	title,
	trailing,
	palette,
	children,
}: {
	title: string
	trailing?: string
	palette: Palette
	children: ReactNode
}) {
	return (
		<View style={{ marginTop: 18 }}>
			<View
				style={{
					alignItems: 'center',
					flexDirection: 'row',
					justifyContent: 'space-between',
					marginBottom: 8,
					marginLeft: 4,
					marginRight: 4,
				}}
			>
				<Text
					style={{
						color: palette.muted,
						fontSize: 12,
						fontWeight: '700',
						letterSpacing: 0.4,
						textTransform: 'uppercase',
					}}
				>
					{title}
				</Text>
				{trailing ? (
					<Text
						style={{
							color: palette.muted,
							fontSize: 12,
							fontWeight: '600',
						}}
					>
						{trailing}
					</Text>
				) : null}
			</View>
			<View
				style={{
					backgroundColor: palette.card,
					borderRadius: 12,
					overflow: 'hidden',
				}}
			>
				{children}
			</View>
		</View>
	)
}

export function Toggle({
	label,
	sub,
	value,
	onChange,
	palette,
	last,
}: {
	label: string
	sub?: string
	value: boolean
	onChange: (next: boolean) => void
	palette: Palette
	last?: boolean
}) {
	return (
		<Pressable
			accessibilityRole="switch"
			accessibilityState={{ checked: value }}
			accessibilityLabel={label}
			onPress={() => onChange(!value)}
			style={{
				alignItems: 'center',
				borderBottomColor: palette.line,
				borderBottomWidth: last ? 0 : 1,
				flexDirection: 'row',
				minHeight: 54,
				paddingHorizontal: 14,
				paddingVertical: 8,
			}}
		>
			<View style={{ flex: 1 }}>
				<Text style={{ color: palette.text, fontSize: 16 }}>{label}</Text>
				{sub ? (
					<Text style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
						{sub}
					</Text>
				) : null}
			</View>
			<View
				style={{
					backgroundColor: value ? palette.blue : palette.line,
					borderRadius: 12,
					height: 24,
					width: 40,
				}}
			>
				<View
					style={{
						backgroundColor: '#ffffff',
						borderRadius: 9,
						height: 18,
						left: value ? 19 : 3,
						position: 'absolute',
						top: 3,
						width: 18,
					}}
				/>
			</View>
		</Pressable>
	)
}

export function Page({
	palette,
	children,
}: {
	palette: Palette
	children: ReactNode
}) {
	return (
		<View style={{ backgroundColor: palette.bg, flex: 1 }}>
			<ScrollView
				contentContainerStyle={{ padding: 12, paddingBottom: 24 }}
				keyboardShouldPersistTaps="handled"
			>
				{children}
			</ScrollView>
		</View>
	)
}

export { paletteFor }
