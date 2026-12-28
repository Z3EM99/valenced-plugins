/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * The four small dialogs the ported screen opens: a list to choose from, a
 * colour, a date, and a line of text. Each is a sheet over the screen, drawn by
 * the host the editor is shown in, and answered through the callback it was
 * called with.
 */
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, Text, View } from 'react-native'

type Any = Record<string, any>

const BRAND = '#5865f2'
const SHEET = '#1e1f22'
const LINE = '#2c2e33'
const TEXT = '#f2f3f5'
const MUTED = '#8a8d93'

const SWATCHES = [
	'#5865f2', '#3ba55c', '#faa61a', '#ed4245', '#eb459e', '#9b59b6',
	'#1abc9c', '#3498db', '#e67e22', '#e91e63', '#2ecc71', '#f1c40f',
	'#000000', '#2f3136', '#99aab5', '#ffffff',
]

interface ChooseOption {
	label: string
	value: string
}

type Dialog =
	| { kind: 'choose'; title: string; options: ChooseOption[]; onPick: (value: string) => void }
	| { kind: 'prompt'; title: string; placeholder?: string; confirm?: string; onSubmit: (value: string) => void }
	| { kind: 'date'; title: string; value?: string; min?: string; onPick: (value: string) => void }
	| { kind: 'color'; value: number; onChange: (value: number) => void }

let open: Dialog | null = null
const listeners = new Set<() => void>()

function show(dialog: Dialog | null): void {
	open = dialog
	for (const listener of listeners) listener()
}

export function choose(title: string, options: ChooseOption[], onPick: (value: string) => void): void {
	show({ kind: 'choose', title, options, onPick })
}

export function prompt(options: {
	title: string
	placeholder?: string
	confirm?: string
	onSubmit: (value: string) => void
}): void {
	show({ kind: 'prompt', ...options })
}

export function pickDate(options: {
	title: string
	value?: string
	min?: string
	onPick: (value: string) => void
}): void {
	show({ kind: 'date', ...options })
}

export function pickColor(value: number, onChange: (value: number) => void): void {
	show({ kind: 'color', value, onChange })
}

const toHex = (value: number) => `#${(value & 0xffffff).toString(16).padStart(6, '0')}`

function parseHex(value: string): number | undefined {
	const clean = value.trim().replace(/^#/, '')
	if (!/^[0-9a-fA-F]{6}$/.test(clean)) return undefined
	return Number.parseInt(clean, 16)
}

/** Draws whichever dialog is open. Mounted once by the screen that hosts the editor. */
export function DialogHost() {
	const [, bump] = useState(0)
	useEffect(() => {
		const listener = () => bump(n => n + 1)
		listeners.add(listener)
		return () => {
			listeners.delete(listener)
		}
	}, [])

	const dialog = open
	const [text, setText] = useState('')
	useEffect(() => {
		if (!dialog) return
		if (dialog.kind === 'date') setText(dialog.value ?? '')
		else if (dialog.kind === 'color') setText(toHex(dialog.value))
		else setText('')
	}, [dialog])

	if (!dialog) return null

	const close = () => show(null)
	const title = dialog.kind === 'color' ? 'Colour' : dialog.title

	const confirm = () => {
		if (dialog.kind === 'prompt') {
			const value = text.trim()
			close()
			if (value) dialog.onSubmit(value)
			return
		}
		if (dialog.kind === 'date') {
			const value = text.trim()
			if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return
			close()
			dialog.onPick(value)
			return
		}
		if (dialog.kind === 'color') {
			const value = parseHex(text)
			if (value === undefined) return
			close()
			dialog.onChange(value)
		}
	}

	const confirming = dialog.kind !== 'choose'

	// Drawn as a sheet over the screen rather than with react-native's Modal:
	// no plugin on this build uses Modal, and a plain absolute view cannot fail
	// to mount the way an untested native component can.
	return (
		<View style={s.overlay}>
			<Pressable style={s.backdrop} onPress={close}>
				<Pressable style={s.sheet} onPress={() => {}}>
					<Text style={s.title}>{title}</Text>
					{dialog.kind === 'choose' ? (
						<ScrollView style={s.list}>
							{dialog.options.map(option => (
								<Pressable
									key={option.value}
									style={s.option}
									onPress={() => {
										close()
										dialog.onPick(option.value)
									}}
								>
									<Text style={s.optionText}>{option.label}</Text>
								</Pressable>
							))}
						</ScrollView>
					) : null}

					{dialog.kind === 'color' ? (
						<View style={s.swatches}>
							{SWATCHES.map(swatch => (
								<Pressable
									key={swatch}
									style={[s.swatch, { backgroundColor: swatch }]}
									onPress={() => {
										close()
										dialog.onChange(parseHex(swatch) ?? dialog.value)
									}}
								/>
							))}
						</View>
					) : null}

					{confirming ? (
						<TextInput
							style={s.input}
							value={text}
							onChangeText={setText}
							placeholder={
								dialog.kind === 'date'
									? 'YYYY-MM-DD'
									: dialog.kind === 'color'
										? '#5865f2'
										: dialog.placeholder
							}
							placeholderTextColor={MUTED}
							autoCapitalize="none"
							autoCorrect={false}
						/>
					) : null}

					<View style={s.buttons}>
						<Pressable style={[s.button, s.secondary]} onPress={close}>
							<Text style={s.buttonText}>Cancel</Text>
						</Pressable>
						{confirming ? (
							<Pressable style={[s.button, s.primary]} onPress={confirm}>
								<Text style={s.buttonText}>
									{dialog.kind === 'prompt' ? dialog.confirm ?? 'OK' : 'OK'}
								</Text>
							</Pressable>
						) : null}
					</View>
				</Pressable>
			</Pressable>
		</View>
	)
}

const s = StyleSheet.create({
	overlay: { ...StyleSheet.absoluteFillObject, zIndex: 50 },
	backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: 24 },
	sheet: { backgroundColor: SHEET, borderRadius: 14, borderWidth: 1, borderColor: LINE, padding: 16 },
	title: { color: TEXT, fontSize: 16, fontWeight: '700', marginBottom: 12 },
	list: { maxHeight: 320 },
	option: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: LINE },
	optionText: { color: TEXT, fontSize: 15 },
	input: {
		height: 44,
		borderRadius: 10,
		borderWidth: 1,
		borderColor: LINE,
		backgroundColor: '#111214',
		color: TEXT,
		paddingHorizontal: 12,
		fontSize: 15,
	},
	swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
	swatch: { width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: LINE },
	buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },
	button: { minWidth: 88, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
	primary: { backgroundColor: BRAND },
	secondary: { backgroundColor: '#2c2e33' },
	buttonText: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
})
