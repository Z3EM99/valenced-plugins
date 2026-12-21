import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { React, ReactNative } from '@valenced/react'
import { PICKER_PATHS } from './config'
import { copyLog, log } from './log'

/**
 * The test panel: it draws a few lines on the sign-in screen and copies them.
 *
 * This build does not change how the screen looks. It answers one question
 * before any drawing is built on top of it: once the plugin stands in front of
 * Discord's sign-in screen, can it reach the screen's own navigation, and can
 * it reach the phone's photo picker.
 */

const { View, Text, Pressable } = ReactNative

function message(error: unknown): string {
	return (
		(error as { message?: string })?.message ?? String(error)
	)
}

function routeNames(state: any): string {
	try {
		const names = Array.isArray(state?.routeNames) ? state.routeNames : []
		const current = state?.routes?.[state?.index ?? 0]?.name
		return `${names.join(',') || '(none)'} | now ${current ?? '?'}`
	} catch {
		return '(unreadable)'
	}
}

const S = {
	host: {
		position: 'absolute',
		top: 44,
		left: 12,
		right: 12,
		padding: 10,
		borderRadius: 12,
		backgroundColor: 'rgba(8,10,16,0.88)',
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

export function Probe({ nav }: { nav: any }) {
	const [lines, setLines] = React.useState<string[]>([])

	React.useEffect(() => {
		const out: string[] = []
		const add = (line: string) => {
			out.push(line)
			log(line)
			setLines(out.slice())
		}

		try {
			add(`nav ${nav ? 'yes' : 'no'} · navigate ${typeof nav?.navigate} · push ${typeof nav?.push}`)
			add(`auth routes: ${routeNames(nav?.getState?.())}`)
			const parent = nav?.getParent?.()
			add(`parent routes: ${parent ? routeNames(parent.getState?.()) : 'none'}`)
		} catch (error) {
			add(`navigation read failed: ${message(error)}`)
		}

		for (const path of PICKER_PATHS) {
			const short = path.split('/').pop()
			try {
				const found = lookupModuleWithImportedPath<any>(path)
				if (Array.isArray(found)) {
					const keys = Object.keys(found[0] ?? {})
					add(`${short}: ${keys.join(',') || '(no keys)'}`)
				} else {
					add(`${short}: not loaded yet`)
				}
			} catch (error) {
				add(`${short}: ${message(error)}`)
			}
		}
	}, [])

	return (
		<View style={S.host}>
			<Text style={S.head}>Login Look · test build</Text>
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
