import { React, ReactNative } from '@valenced/react'
import { GRAIN, MARK } from './assets'
import type { Item, Settings } from './store'
import type { Theme } from './themes'

/**
 * The sign-in screen as the plugin draws it.
 *
 * Nothing here is Discord's: the sky, the logo, the words and the two buttons
 * are all ours, laid where the user put them. The buttons hand over to
 * Discord's own sign-in screens, so the signing in is still Discord's.
 */

const { View, Text, Pressable, Image, StyleSheet, useWindowDimensions } = ReactNative as any

const MARK_RATIO = 0.766

/** The sky, and a wash that lifts or deepens it. */
function skyStyles(theme: Theme, settings: Settings): any[] {
	const dim = Math.max(0, Math.min(1, settings.darkness / 100))
	const lift = Math.max(0, Math.min(1, settings.brightness / 100))
	const wash = dim > 0.5 ? '#000000' : '#ffffff'
	return [
		StyleSheet.absoluteFill,
		{ backgroundColor: theme.base, experimental_backgroundImage: theme.sky },
		{
			...StyleSheet.absoluteFillObject,
			backgroundColor: wash,
			opacity: Math.abs(dim - 0.5) * 0.55 + (1 - lift) * 0.06,
		},
	]
}

function box(item: Item, width: number, height: number) {
	return {
		position: 'absolute' as const,
		left: item.x * width - (item.w * width) / 2,
		top: item.y * height,
		width: item.w * width,
	}
}

export function LookScreen({
	theme,
	settings,
	onLogin,
	onRegister,
}: {
	theme: Theme
	settings: Settings
	onLogin: () => void
	onRegister: () => void
}) {
	const { width, height } = useWindowDimensions()
	const layout = settings.layout
	const grain = Math.max(0, Math.min(1, settings.grain / 100)) * theme.grain * 3
	const logo = layout.logo
	const heading = layout.heading
	const subtitle = layout.subtitle
	const register = layout.register
	const login = layout.login

	return (
		<View style={{ flex: 1, backgroundColor: theme.base }}>
			<View style={skyStyles(theme, settings)} />

			{settings.photo ? (
				<Image
					source={{ uri: settings.photo }}
					style={[
						StyleSheet.absoluteFillObject,
						{ opacity: Math.max(0, Math.min(1, settings.photoOpacity / 100)) },
					]}
					blurRadius={settings.photoBlur}
					resizeMode="cover"
				/>
			) : null}

			{grain > 0.01 ? (
				<Image
					source={{ uri: GRAIN }}
					style={[StyleSheet.absoluteFillObject, { opacity: grain }]}
					resizeMode="repeat"
				/>
			) : null}

			{theme.frame ? (
				<View
					pointerEvents="none"
					style={{
						position: 'absolute',
						left: 14,
						right: 14,
						top: 14,
						bottom: 14,
						borderRadius: 22,
						borderWidth: 1,
						borderColor: theme.frame,
					}}
				/>
			) : null}

			{theme.innerFrame ? (
				<View
					pointerEvents="none"
					style={{
						position: 'absolute',
						left: 20,
						right: 20,
						top: 20,
						bottom: 20,
						borderRadius: 18,
						borderWidth: 1,
						borderColor: theme.innerFrame,
					}}
				/>
			) : null}

			{theme.brackets ? (
				<>
					<View
						pointerEvents="none"
						style={{
							position: 'absolute',
							left: 22,
							top: 56,
							width: 34,
							height: 34,
							borderLeftWidth: 1,
							borderTopWidth: 1,
							borderColor: 'rgba(220,228,240,.28)',
						}}
					/>
					<View
						pointerEvents="none"
						style={{
							position: 'absolute',
							right: 22,
							top: 56,
							width: 34,
							height: 34,
							borderRightWidth: 1,
							borderTopWidth: 1,
							borderColor: 'rgba(220,228,240,.28)',
						}}
					/>
				</>
			) : null}

			{logo.visible ? (
				<View style={{ ...box(logo, width, height), marginTop: -logo.size * 0.42 }}>
					<Image
						source={{ uri: MARK }}
						style={{ width: logo.size, height: logo.size * MARK_RATIO, alignSelf: 'center' }}
						resizeMode="contain"
					/>
				</View>
			) : null}

			{heading.visible ? (
				<View style={{ ...box(heading, width, height), marginTop: -heading.size * 0.6 }}>
					<Text
						style={{
							textAlign: 'center',
							color: heading.colour ?? theme.headingColour,
							fontSize: heading.size,
							fontWeight: '900',
							letterSpacing: heading.letter ?? 1.6,
							fontFamily: heading.font,
						}}
					>
						{heading.text ?? 'WELCOME TO DISCORD'}
					</Text>
				</View>
			) : null}

			{subtitle.visible ? (
				<View style={{ ...box(subtitle, width, height), marginTop: -subtitle.size * 0.75 }}>
					<Text
						style={{
							textAlign: 'center',
							color: subtitle.colour ?? theme.subColour,
							fontSize: subtitle.size,
							lineHeight: subtitle.size * 1.5,
							fontFamily: subtitle.font,
							letterSpacing: subtitle.letter ?? 0,
						}}
					>
						{subtitle.text ?? ''}
					</Text>
				</View>
			) : null}

			{theme.rule ? (
				<View
					pointerEvents="none"
					style={{
						position: 'absolute',
						left: '40%',
						right: '40%',
						top: subtitle.y * height + subtitle.size * 2.4,
						height: 1,
						backgroundColor: theme.rule,
					}}
				/>
			) : null}

			{register.visible ? (
				<Pressable
					onPress={onRegister}
					style={{
						...box(register, width, height),
						marginTop: -(register.size * 3.4) / 2,
						height: register.size * 3.4,
						borderRadius: register.radius ?? 14,
						backgroundColor:
							register.bg && register.bg !== 'none' ? register.bg : theme.registerBackground,
						borderWidth: 1,
						borderColor: theme.registerBorder,
						alignItems: 'center',
						justifyContent: 'center',
						opacity: register.opacity ?? 1,
					}}
				>
					<Text
						style={{
							color: register.colour ?? theme.registerColour,
							fontSize: register.size,
							fontFamily: register.font,
						}}
					>
						{register.text ?? 'Register'}
					</Text>
				</Pressable>
			) : null}

			{login.visible ? (
				<Pressable
					onPress={onLogin}
					style={{
						...box(login, width, height),
						marginTop: -(login.size * 3.4) / 2,
						height: login.size * 3.4,
						borderRadius: login.radius ?? 14,
						backgroundColor:
							login.bg && login.bg !== 'none' ? login.bg : theme.loginBackground,
						borderWidth: 1,
						borderColor: theme.loginBorder,
						alignItems: 'center',
						justifyContent: 'center',
						opacity: login.opacity ?? 1,
					}}
				>
					<Text
						style={{
							color: login.colour ?? theme.loginColour,
							fontSize: login.size,
							fontFamily: login.font,
						}}
					>
						{login.text ?? 'Log In'}
					</Text>
				</Pressable>
			) : null}
		</View>
	)
}
