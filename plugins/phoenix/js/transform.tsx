import { Design } from '@valenced/discord/design'
import { createElement, useState } from 'react'
import { Linking, Modal, Pressable, Text, View } from 'react-native'
import { APK_URL, OPEN_LINK } from './config'
import { log, noteError, toast } from './log'

/**
 * Discord's Phoenix page, kept as it is, with its call to action turned into
 * the two buttons he asked for.
 *
 * The button is found in the tree the screen renders: the element that takes a
 * press and carries a "Nitro" label. It is reused as-is - same component, same
 * props, same gradient - with a new label and a new action, and a second copy
 * of it sits underneath for Open Phoenix. Nothing else on the page changes.
 *
 * If that button is not in the tree, the page still gets both actions as
 * Discord's own settings rows rather than nothing at all.
 */

const { Stack, TableRow, TableRowGroup } = Design

const DOWNLOAD_LABEL = 'Download Phoenix'
const OPEN_LABEL = 'Open Phoenix'
const NITRO = /get nitro|nitro/i

let logged = false
let loggedProps = false

interface El {
	type: any
	props: any
	key?: any
}

function isElement(node: any): node is El {
	return (
		node != null &&
		typeof node === 'object' &&
		!Array.isArray(node) &&
		node.type !== undefined &&
		node.props !== undefined
	)
}

function clone(el: El, props: any, key?: string): El {
	const next: El = { ...el, props: { ...el.props, ...props } }
	if (key !== undefined) next.key = key
	return next
}

/** True when the label anywhere under this element mentions Nitro. */
function mentionsNitro(node: any): boolean {
	if (typeof node === 'string') return NITRO.test(node)
	if (Array.isArray(node)) return node.some(mentionsNitro)
	if (isElement(node)) {
		if (mentionsNitro(node.props?.children)) return true
		// A button can carry its label as a prop instead of a child.
		for (const value of Object.values(node.props ?? {})) {
			if (typeof value === 'string' && NITRO.test(value)) return true
		}
	}
	return false
}

function takesPress(el: El): boolean {
	const props = el.props ?? {}
	return (
		typeof props.onPress === 'function' ||
		typeof props.onPressIn === 'function' ||
		typeof props.onLongPress === 'function'
	)
}

function typeName(node: any): string {
	const type = node?.type
	if (typeof type === 'function') return type.__name ?? type.displayName ?? type.name ?? ''
	if (typeof type === 'string') return type
	return ''
}

/** Drops the small pictures that belong to the old label (the Nitro badge). */
function withoutIcons(node: any): any {
	if (!Array.isArray(node)) return node
	return node.filter(child => !/icon|badge/i.test(typeName(child)))
}

/** Rewrites the label inside a button without touching the way it looks. */
function relabel(node: any, label: string): [any, boolean] {
	if (typeof node === 'string') {
		return NITRO.test(node) ? [label, true] : [node, false]
	}
	if (Array.isArray(node)) {
		let done = false
		const out = node.map(child => {
			const [next, hit] = relabel(child, label)
			done = done || hit
			return next
		})
		return [out, done]
	}
	if (isElement(node)) {
		const [children, hitChildren] = relabel(node.props?.children, label)
		if (hitChildren) return [clone(node, { children }), true]

		for (const [key, value] of Object.entries(node.props ?? {})) {
			if (key === 'children') continue
			if (typeof value === 'string' && NITRO.test(value)) {
				return [clone(node, { [key]: label }), true]
			}
		}
		return [node, false]
	}
	return [node, false]
}

async function open(url: string): Promise<boolean> {
	try {
		await Linking.openURL(url)
		return true
	} catch (error) {
		noteError('open', error)
		return false
	}
}

const download = async () => {
	if (!APK_URL) {
		log('download pressed with no APK link set')
		toast('The APK link is not set yet.')
		return
	}
	log(`download ${APK_URL}`)
	const ok = await open(APK_URL)
	toast(
		ok
			? 'Opening the download. Install it, then press Open Phoenix.'
			: 'That download link could not be opened.',
	)
}

/** The same button as Discord's, holding the warning before it opens Phoenix. */
function OpenButton({ template }: { template: El }) {
	const [confirming, setConfirming] = useState(false)

	const openPhoenix = async () => {
		setConfirming(false)
		log(`open ${OPEN_LINK}`)
		const ok = await open(OPEN_LINK)
		if (!ok) toast('Phoenix did not open. Install the APK first.')
	}

	return (
		<>
			{clone(template, { onPress: () => setConfirming(true) })}
			<Modal
				animationType="fade"
				onRequestClose={() => setConfirming(false)}
				transparent
				visible={confirming}
			>
				<View
					style={{
						alignItems: 'center',
						backgroundColor: 'rgba(0,0,0,0.7)',
						flex: 1,
						justifyContent: 'center',
						padding: 24,
					}}
				>
					<View
						style={{
							backgroundColor: '#0a0a0c',
							borderColor: '#262629',
							borderRadius: 16,
							borderWidth: 1,
							padding: 20,
							width: '100%',
						}}
					>
						<Text style={{ color: '#f2f3f5', fontSize: 17, fontWeight: '600' }}>
							Phoenix has no plugins
						</Text>
						<Text
							style={{
								color: '#d4d5d8',
								fontSize: 14,
								lineHeight: 21,
								marginTop: 10,
							}}
						>
							Phoenix runs without Valenced, so none of your plugins, themes or
							settings will be there. Discord stays installed and you can come
							back to it any time.
						</Text>
						<View style={{ flexDirection: 'row', marginTop: 18 }}>
							<Pressable
								accessibilityLabel="Cancel"
								accessibilityRole="button"
								onPress={() => setConfirming(false)}
								style={({ pressed }: { pressed: boolean }) => ({
									alignItems: 'center',
									borderColor: '#262629',
									borderRadius: 10,
									borderWidth: 1,
									flex: 1,
									justifyContent: 'center',
									minHeight: 46,
									opacity: pressed ? 0.85 : 1,
								})}
							>
								<Text style={{ color: '#d4d5d8', fontSize: 15 }}>Cancel</Text>
							</Pressable>
							<View style={{ width: 10 }} />
							<Pressable
								accessibilityLabel="Open Phoenix anyway"
								accessibilityRole="button"
								onPress={openPhoenix}
								style={({ pressed }: { pressed: boolean }) => ({
									alignItems: 'center',
									backgroundColor: '#5865f2',
									borderRadius: 10,
									flex: 1,
									justifyContent: 'center',
									minHeight: 46,
									opacity: pressed ? 0.85 : 1,
								})}
							>
								<Text style={{ color: '#ffffff', fontSize: 15, fontWeight: '600' }}>
									Open Phoenix
								</Text>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>
		</>
	)
}

/** Both actions as Discord rows, for when the page has no button to reuse. */
function FallbackRows() {
	return (
		<TableRowGroup>
			<TableRow
				icon={undefined}
				label={DOWNLOAD_LABEL}
				onPress={download}
				subLabel="Gets the patched Phoenix APK"
			/>
			<TableRow
				icon={undefined}
				label={OPEN_LABEL}
				onPress={() => {
					void open(OPEN_LINK).then(ok => {
						if (!ok) toast('Phoenix did not open. Install the APK first.')
					})
				}}
				subLabel="Runs Phoenix on this phone"
			/>
		</TableRowGroup>
	)
}

export function patchTree(tree: any): any {
	try {
		const state = { done: false, used: 'none' }

		const stripIcons = (node: any): any => {
			if (!isElement(node)) return node
			const children = node.props?.children
			if (!Array.isArray(children)) return node
			return clone(node, { children: withoutIcons(children) })
		}

		const replace = (el: El, how: string): any[] => {
			const [downloadLabeled, downloadHit] = relabel(el, DOWNLOAD_LABEL)
			const [openLabeled, openHit] = relabel(el, OPEN_LABEL)

			const downloadBase = downloadHit
				? stripIcons(downloadLabeled)
				: clone(el, { children: createElement(Text, null, DOWNLOAD_LABEL) })
			const openBase = openHit
				? stripIcons(openLabeled)
				: clone(el, { children: createElement(Text, null, OPEN_LABEL) })

			if (!downloadHit && !openHit && !loggedProps) {
				loggedProps = true
				const name =
					typeof el.type === 'function'
						? (el.type.__name ?? el.type.displayName ?? el.type.name ?? 'anonymous')
						: String(el.type)
				const keys = Object.keys(el.props ?? {}).slice(0, 12).join(', ')
				log(`no label on the button (${name}); props: ${keys}`)
			}

			state.used = how
			return [
				clone(downloadBase, { onPress: download }, 'phoenix-download'),
				<OpenButton key="phoenix-open" template={openBase} />,
			]
		}

		const walk = (node: any): any => {
			if (state.done) return node
			if (Array.isArray(node)) {
				const out: any[] = []
				for (const child of node) {
					if (!state.done && isElement(child) && takesPress(child) && mentionsNitro(child)) {
						out.push(...replace(child, 'button'))
						state.done = true
						continue
					}
					out.push(walk(child))
				}
				return out
			}
			if (isElement(node)) {
				if (takesPress(node) && mentionsNitro(node)) {
					state.done = true
					return replace(node, 'button')
				}
				const children = walk(node.props?.children)
				if (children !== node.props?.children) return clone(node, { children })
			}
			return node
		}

		let next = walk(tree)

		if (!state.done) {
			// No labelled button: use the last thing on the page that takes a press.
			let last: { parent: any[]; index: number } | null = null
			const scan = (node: any) => {
				if (Array.isArray(node)) {
					node.forEach((child, index) => {
						if (isElement(child) && takesPress(child)) last = { parent: node, index }
						scan(child)
					})
				} else if (isElement(node)) {
					scan(node.props?.children)
				}
			}
			scan(next)
			const hit = last as { parent: any[]; index: number } | null
			if (hit) {
				const el = hit.parent[hit.index] as El
				hit.parent.splice(hit.index, 1, ...replace(el, 'pressable'))
			}
		}

		if (state.used === 'none') {
			log('the Phoenix page had no button to reuse; adding the rows instead')
			if (isElement(next)) {
				next = clone(next, {
					children: [next.props?.children, <FallbackRows key="phoenix-rows" />],
				})
			}
			state.used = 'rows'
		}

		if (!logged) {
			logged = true
			log(`Phoenix page patched: ${state.used}`)
		}
		return next
	} catch (error) {
		noteError('patchTree', error)
		return tree
	}
}
