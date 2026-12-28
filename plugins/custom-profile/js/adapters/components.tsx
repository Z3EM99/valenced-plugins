/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The handful of design-system pieces the ported screen is built from: Text,
 * TextInput, Button, Stack, TableRow, TableRowGroup and TableSwitchRow. They
 * take the same props the screen already passes, and draw the same shapes:
 * a rounded field under its own label, a card of rows with dividers, an
 * outlined button that fills its row when asked.
 */
import type { ReactNode } from 'react'
import {
	ActivityIndicator,
	Image,
	Pressable,
	StyleSheet,
	Switch,
	Text as RNText,
	TextInput as RNTextInput,
	View,
} from 'react-native'
import { semanticColorOf } from './color'
import { TextStyleSheet } from './styles'

type Any = Record<string, any>

const BRAND = '#5865f2'
const RED = '#ed4245'

const COLORS: Record<string, string> = {
	'text-default': semanticColorOf('TEXT_DEFAULT'),
	'text-normal': semanticColorOf('TEXT_NORMAL'),
	'text-muted': semanticColorOf('TEXT_MUTED'),
	'text-subtle': semanticColorOf('TEXT_SUBTLE'),
	'text-brand': BRAND,
	'text-danger': RED,
}

/* ------------------------------------------------------------------- Text -- */

export function Text(props: {
	variant?: string
	color?: string
	style?: Any
	numberOfLines?: number
	children?: ReactNode
}) {
	const variant = props.variant ? TextStyleSheet[props.variant] : undefined
	const color = props.color ? COLORS[props.color] ?? semanticColorOf('TEXT_DEFAULT') : undefined
	return (
		<RNText
			numberOfLines={props.numberOfLines}
			style={[variant as Any, color ? { color } : null, props.style]}
		>
			{props.children}
		</RNText>
	)
}

/* --------------------------------------------------------------- TextInput -- */

export function TextInput(props: {
	label?: string
	value?: string
	placeholder?: string
	onChange?: (value: string) => void
	multiline?: boolean
	keyboardType?: Any
	autoCapitalize?: Any
	autoCorrect?: boolean
	maxLength?: number
	isClearable?: boolean
	state?: 'error' | undefined
	style?: Any
	editable?: boolean
}) {
	const error = props.state === 'error'
	const field = (
		<View style={[c.input, props.multiline ? c.inputTall : null, error ? c.inputError : null, props.style]}>
			<RNTextInput
				style={[c.inputText, props.multiline ? c.inputTextTall : null]}
				value={props.value ?? ''}
				placeholder={props.placeholder}
				placeholderTextColor={semanticColorOf('TEXT_MUTED')}
				onChangeText={props.onChange}
				multiline={props.multiline}
				keyboardType={props.keyboardType}
				autoCapitalize={props.autoCapitalize}
				autoCorrect={props.autoCorrect}
				maxLength={props.maxLength}
				editable={props.editable}
			/>
			{props.isClearable && props.value ? (
				<Pressable
					style={c.clear}
					onPress={() => props.onChange?.('')}
					accessibilityRole="button"
					accessibilityLabel="Clear"
				>
					<RNText style={c.clearText}>x</RNText>
				</Pressable>
			) : null}
		</View>
	)

	if (!props.label) return field
	return (
		<View>
			<RNText style={c.label}>{props.label}</RNText>
			{field}
		</View>
	)
}

/* ----------------------------------------------------------------- Button -- */

const HEIGHTS: Record<string, number> = { sm: 34, md: 44, lg: 52 }

export function Button(props: {
	size?: 'sm' | 'md' | 'lg'
	variant?: 'primary' | 'secondary' | 'destructive'
	text: string
	icon?: number
	onPress?: () => void
	grow?: boolean
	loading?: boolean
	disabled?: boolean
}) {
	const height = HEIGHTS[props.size ?? 'md'] ?? 44
	const primary = props.variant === 'primary'
	const destructive = props.variant === 'destructive'
	const background = primary ? BRAND : destructive ? RED : semanticColorOf('BACKGROUND_MOD_STRONG')
	const foreground = primary || destructive ? '#ffffff' : semanticColorOf('TEXT_DEFAULT')
	const textSize = props.size === 'sm' ? 13 : props.size === 'lg' ? 17 : 15

	return (
		<Pressable
			accessibilityRole="button"
			onPress={props.onPress}
			disabled={props.disabled || props.loading}
			style={({ pressed }) => [
				c.button,
				{ height, backgroundColor: background },
				props.grow ? { flex: 1 } : null,
				pressed ? { opacity: 0.8 } : null,
				props.disabled ? { opacity: 0.5 } : null,
			]}
		>
			{props.loading ? (
				<ActivityIndicator size="small" color={foreground} />
			) : (
				<>
					{typeof props.icon === 'number' ? (
						<Image
							source={props.icon}
							style={{ width: textSize + 3, height: textSize + 3, tintColor: foreground, marginRight: 8 }}
						/>
					) : null}
					<RNText style={{ color: foreground, fontSize: textSize, fontWeight: primary ? '700' : '600' }}>
						{props.text}
					</RNText>
				</>
			)}
		</Pressable>
	)
}

/* ------------------------------------------------------------------ Stack -- */

export function Stack(props: { spacing?: number; children?: ReactNode; style?: Any }) {
	return <View style={[{ gap: props.spacing ?? 8 }, props.style]}>{props.children}</View>
}

/* --------------------------------------------------------------- TableRow -- */

export function TableRowGroup(props: { title?: string; children?: ReactNode }) {
	return (
		<View>
			{props.title ? <RNText style={c.groupTitle}>{props.title}</RNText> : null}
			<View style={c.group}>{props.children}</View>
		</View>
	)
}

export function TableRow(props: {
	label: string
	subLabel?: string
	icon?: ReactNode
	arrow?: boolean
	trailing?: ReactNode
	onPress?: () => void
	disabled?: boolean
}) {
	return (
		<Pressable
			style={({ pressed }) => [c.row, pressed && props.onPress ? { opacity: 0.75 } : null]}
			onPress={props.onPress}
			disabled={!props.onPress}
		>
			{props.icon ? <View style={c.rowIcon}>{props.icon}</View> : null}
			<View style={c.rowText}>
				<RNText style={c.rowLabel}>{props.label}</RNText>
				{props.subLabel ? <RNText style={c.rowSub}>{props.subLabel}</RNText> : null}
			</View>
			{props.trailing}
			{props.arrow ? <RNText style={c.rowArrow}>{'>'}</RNText> : null}
		</Pressable>
	)
}

export function TableSwitchRow(props: {
	label: string
	subLabel?: string
	value: boolean
	onValueChange: (value: boolean) => void
}) {
	return (
		<View style={c.row}>
			<View style={c.rowText}>
				<RNText style={c.rowLabel}>{props.label}</RNText>
				{props.subLabel ? <RNText style={c.rowSub}>{props.subLabel}</RNText> : null}
			</View>
			<Switch
				value={props.value}
				onValueChange={props.onValueChange}
				trackColor={{ false: semanticColorOf('BORDER_STRONG'), true: BRAND }}
				thumbColor="#ffffff"
			/>
		</View>
	)
}

const c = StyleSheet.create({
	label: {
		color: semanticColorOf('TEXT_MUTED'),
		fontSize: 14,
		marginBottom: 8,
	},
	input: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: 44,
		borderRadius: 10,
		borderWidth: 1,
		borderColor: semanticColorOf('BORDER_SUBTLE'),
		backgroundColor: semanticColorOf('BACKGROUND_MOD_NORMAL'),
		paddingHorizontal: 12,
	},
	inputTall: { minHeight: 96, alignItems: 'flex-start', paddingVertical: 10 },
	inputError: { borderColor: RED },
	inputText: { flex: 1, color: semanticColorOf('TEXT_DEFAULT'), fontSize: 15, padding: 0 },
	inputTextTall: { minHeight: 76, textAlignVertical: 'top' },
	clear: {
		width: 22,
		height: 22,
		borderRadius: 11,
		backgroundColor: semanticColorOf('BORDER_STRONG'),
		alignItems: 'center',
		justifyContent: 'center',
		marginLeft: 8,
	},
	clearText: { color: semanticColorOf('TEXT_DEFAULT'), fontSize: 11, lineHeight: 13 },
	button: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		borderRadius: 10,
		paddingHorizontal: 14,
	},
	groupTitle: {
		color: semanticColorOf('TEXT_MUTED'),
		fontSize: 12,
		fontWeight: '600',
		letterSpacing: 0.4,
		marginBottom: 6,
	},
	group: {
		backgroundColor: semanticColorOf('BACKGROUND_MOD_SUBTLE'),
		borderRadius: 12,
		borderWidth: 1,
		borderColor: semanticColorOf('BORDER_SUBTLE'),
		overflow: 'hidden',
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: 48,
		paddingHorizontal: 12,
		paddingVertical: 8,
	},
	rowIcon: { marginRight: 10 },
	rowText: { flex: 1 },
	rowLabel: { color: semanticColorOf('TEXT_DEFAULT'), fontSize: 15 },
	rowSub: { color: semanticColorOf('TEXT_MUTED'), fontSize: 12, marginTop: 2 },
	rowArrow: { color: semanticColorOf('TEXT_MUTED'), fontSize: 15, marginLeft: 8 },
})
