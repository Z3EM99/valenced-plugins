import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { React, ReactNative } from '@valenced/react'
import { PICKER_PATHS } from './config'
import { copyLog, log } from './log'

/**
 * The panel that says what the plugin can and cannot reach on the sign-in
 * screen. It is only drawn while Discord's own screen is showing, so the themed
 * screen stays clean.
 */

const { View, Text, Pressable } = ReactNative

function message(error: unknown): string {
	return (error as { message?: string })?.message ?? String(error)
}

const S = {
	host: {
		position: 'absolute',
		top: 44,
		left: 12,
		right: 12,
		padding: 10,
		borderRadius: 12,
		backgroundColor: 'rgba(8,10,16,0.90)',
		borderWidth: 1,
		borderColor: 'rgba(160,190,255,0.28)',
		zIndex: 20,
		elevation: 8,
	},
	head: { color: '#cfe0ff', fontSize: 11, fontWeight: '700', marginBottom: 4 },
	line: { color: '#dfe6f2', fontSize: 10, lineHeight: 14 },
	button: {
		marginTop: 6,
		alignSelf: 'flex-start',
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 8,
		backgroundColor: 'rgba(160,190,255,0.18)',
	},
	buttonText: { color: '#cfe0ff', fontSize: 10, fontWeight: '600' },
}

export function pickerReport(): string[] {
	const out: string[] = []
	for (const path of PICKER_PATHS) {
		const short = path.split('/').pop()
		try {
			const found = lookupModuleWithImportedPath<any>(path)
			if (Array.isArray(found)) {
				const keys = Object.keys(found[0] ?? {})
				out.push(`picker ${short}: ${keys.join(',') || '(no exports)'}`)
			} else {
				out.push(`picker ${short}: not loaded yet`)
			}
		} catch (error) {
			out.push(`picker ${short}: ${message(error)}`)
		}
	}
	return out
}

/** Ask the picker question now, from anywhere, and keep the answer in the log. */
export function probePicker(): string[] {
	const lines = pickerReport()
	for (const line of lines) log(line)
	return lines
}

export function Probe({
	nav,
	names,
	targets,
}: {
	nav?: any
	names?: string[]
	targets?: { login?: string; register?: string }
}) {
	const [lines, setLines] = React.useState<string[]>([])

	React.useEffect(() => {
		const out: string[] = []
		const add = (line: string) => {
			out.push(line)
			log(line)
			setLines(out.slice())
		}

		add(`navigation: ${nav ? 'present' : 'missing'}`)
		add(`screens named: ${names && names.length ? names.join(', ') : '(none)'}`)
		add(
			`targets: login ${targets?.login ?? 'not found'} · register ${targets?.register ?? 'not found'}`,
		)
		for (const line of pickerReport()) add(line)
	}, [])

	return (
		<View style={S.host}>
			<Text style={S.head}>Login Look · what it can reach</Text>
			{lines.map(line => (
				<Text key={line} style={S.line}>
					{line}
				</Text>
			))}
			<Pressable style={S.button} onPress={copyLog} hitSlop={8}>
				<Text style={S.buttonText}>Copy</Text>
			</Pressable>
		</View>
	)
}
