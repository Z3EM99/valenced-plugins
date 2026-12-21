import { React, ReactNative } from '@valenced/react'
import { GRAIN, MARK } from './assets'
import type { Item, Piece as PieceName, Settings } from './store'
import type { Theme } from './themes'

/**
 * The sign-in screen as the plugin draws it.
 *
 * Nothing here is Discord's: the sky, the logo, the words and the two buttons
 * are all ours, laid where the user put them. The buttons hand over to
 * Discord's own sign-in screens, so the signing in is still Discord's.
 *
 * The editor draws its frames around these very views, so a frame sits exactly
 * where the piece does, whatever the phone's size.
 */

const { View, Text, Pressable, Image, StyleSheet, useWindowDimensions } = ReactNative as any

const MARK_RATIO = 0.765625

export interface Editing {
	selected: PieceName | null
	handlers: Record<string, any>
}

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

/** One piece: placed by its centre, framed by the editor when it is picked. */
function Piece({
	item,
	width,
	height,
	name,
	editing,
	children,
}: {
	item: Item
	width: number
	height: number
	name: PieceName
	editing?: Editing
	children: any
}) {
	if (!item.visible) return null
	const on = editing?.selected === name
	return (
		<View
			{...(editing ? editing.handlers[name] : {})}
			style={{
				position: 'absolute',
				left: item.x * width - (item.w * width) / 2,
				top: item.y * height,
				width: item.w * width,
				transform: [{ translateY: -item.size * 0.6 }],
				borderWidth: editing ? (on ? 2 : 1) : 0,
				borderColor: on ? '#3E7BFA' : 'rgba(255,255,255,0.22)',
				borderStyle: on ? 'solid' : 'dashed',
				borderRadius: 8,
				backgroundColor: on ? 'rgba(62,123,250,0.10)' : 'transparent',
			}}
		>
			{children}
		</View>
	)
}

export function LookScreen({
	theme,
	settings,
	onLogin,
	onRegister,
	editing,
	frame,
}: {
	theme: Theme
	settings: Settings
	onLogin: () => void
	onRegister: () => void
	editing?: Editing
	/** The box the screen is drawn in. The editor measures its own, so a frame
	 *  drawn over a piece uses exactly the numbers the piece was placed with. */
	frame?: { width: number; height: number }
}) {
	const window = useWindowDimensions()
	const width = frame?.width ?? window.width
	const height = frame?.height ?? window.height
	const layout = settings.layout
	const grain = Math.max(0, Math.min(1, settings.grain / 100)) * theme.grain * 3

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
					style={{ position: 'absolute', left: 14, right: 14, top: 14, bottom: 14, borderRadius: 22, borderWidth: 1, borderColor: theme.frame }}
				/>
			) : null}

			{theme.innerFrame ? (
				<View
					pointerEvents="none"
					style={{ position: 'absolute', left: 20, right: 20, top: 20, bottom: 20, borderRadius: 18, borderWidth: 1, borderColor: theme.innerFrame }}
				/>
			) : null}

			{theme.brackets ? (
				<>
					<View pointerEvents="none" style={{ position: 'absolute', left: 22, top: 56, width: 34, height: 34, borderLeftWidth: 1, borderTopWidth: 1, borderColor: 'rgba(220,228,240,.28)' }} />
					<View pointerEvents="none" style={{ position: 'absolute', right: 22, top: 56, width: 34, height: 34, borderRightWidth: 1, borderTopWidth: 1, borderColor: 'rgba(220,228,240,.28)' }} />
				</>
			) : null}

			<Piece item={layout.logo} width={width} height={height} name="logo" editing={editing}>
				<Image
					source={{ uri: MARK }}
					style={{ width: layout.logo.size, height: layout.logo.size * MARK_RATIO, alignSelf: 'center' }}
					resizeMode="contain"
				/>
			</Piece>

			<Piece item={layout.heading} width={width} height={height} name="heading" editing={editing}>
				<Text
					style={{
						width: '100%',
						textAlign: 'center',
						color: layout.heading.colour ?? theme.headingColour,
						fontSize: layout.heading.size,
						fontWeight: '900',
						letterSpacing: layout.heading.letter ?? 1.6,
						fontFamily: layout.heading.font,
					}}
				>
					{layout.heading.text ?? 'WELCOME TO DISCORD'}
				</Text>
			</Piece>

			<Piece item={layout.subtitle} width={width} height={height} name="subtitle" editing={editing}>
				<Text
					style={{
						width: '100%',
						textAlign: 'center',
						color: layout.subtitle.colour ?? theme.subColour,
						fontSize: layout.subtitle.size,
						lineHeight: layout.subtitle.size * 1.5,
						fontFamily: layout.subtitle.font,
						letterSpacing: layout.subtitle.letter ?? 0,
					}}
				>
					{layout.subtitle.text ?? ''}
				</Text>
			</Piece>

			{theme.rule ? (
				<View
					pointerEvents="none"
					style={{
						position: 'absolute',
						left: '40%',
						right: '40%',
						top: layout.subtitle.y * height + layout.subtitle.size * 2.4,
						height: 1,
						backgroundColor: theme.rule,
					}}
				/>
			) : null}

			<Piece item={layout.register} width={width} height={height} name="register" editing={editing}>
				<Pressable
					onPress={editing ? undefined : onRegister}
					style={{
						height: layout.register.size * 3.4,
						borderRadius: layout.register.radius ?? 14,
						backgroundColor: layout.register.bg && layout.register.bg !== 'none' ? layout.register.bg : theme.registerBackground,
						borderWidth: 1,
						borderColor: theme.registerBorder,
						alignItems: 'center',
						justifyContent: 'center',
						opacity: layout.register.opacity ?? 1,
					}}
				>
					<Text style={{ color: layout.register.colour ?? theme.registerColour, fontSize: layout.register.size, fontFamily: layout.register.font }}>
						{layout.register.text ?? 'Register'}
					</Text>
				</Pressable>
			</Piece>

			<Piece item={layout.login} width={width} height={height} name="login" editing={editing}>
				<Pressable
					onPress={editing ? undefined : onLogin}
					style={{
						height: layout.login.size * 3.4,
						borderRadius: layout.login.radius ?? 14,
						backgroundColor: layout.login.bg && layout.login.bg !== 'none' ? layout.login.bg : theme.loginBackground,
						borderWidth: 1,
						borderColor: theme.loginBorder,
						alignItems: 'center',
						justifyContent: 'center',
						opacity: layout.login.opacity ?? 1,
					}}
				>
					<Text style={{ color: layout.login.colour ?? theme.loginColour, fontSize: layout.login.size, fontFamily: layout.login.font }}>
						{layout.login.text ?? 'Log In'}
					</Text>
				</Pressable>
			</Piece>
		</View>
	)
}
