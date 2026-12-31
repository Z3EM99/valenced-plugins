/*
 * Part of Plugin Manager, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * Our own dialog: the list of updates and the report of what was installed.
 *
 * The app's alert carries a title, some text and a couple of buttons, which is not a list and
 * cannot be styled. This one is drawn by us, in a translucent dark card with a hairline edge and
 * our own glass buttons, so the list looks like a list.
 *
 * There is no blur available to a plugin on this client - the app exposes no blur view in its
 * externals - so the glass here is a translucent surface over a dimmed backdrop, not a real blur.
 */
import { Design } from '@valenced/discord/design'
import { createElement, useEffect, useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { usable } from './live'
import { log } from './log'

type Any = Record<string, any>

export interface DialogAction {
	text: string
	onPress?: () => void
}

export interface DialogContent {
	title: string
	/** One line per row: a plugin and its versions. */
	lines: string[]
	/** A line under the list. */
	note?: string
	primary?: DialogAction
	secondary?: DialogAction
}

/** What is on screen right now. */
let current: DialogContent | null = null
const listeners = new Set<() => void>()

function notify(): void {
	for (const listener of [...listeners]) {
		try {
			listener()
		} catch {
			// A listener that cannot redraw is not our problem.
		}
	}
}

/** The app's modal, when this build has one. Without it, the caller falls back to an alert. */
export function dialogAvailable(): boolean {
	try {
		return typeof (Modal as Any) === 'function' || typeof (Modal as Any) === 'object'
	} catch {
		return false
	}
}

/** Shows a dialog. */
export function openDialog(content: DialogContent): void {
	current = content
	log(`dialog: showing "${content.title}" with ${content.lines.length} row(s)`)
	notify()
}

/** Closes it. */
export function closeDialog(): void {
	current = null
	notify()
}

/** The dialog as it is now, and a redraw whenever it changes. */
export function useDialog(): DialogContent | null {
	const [, bump] = useState(0)
	useEffect(() => {
		const listener = () => bump((n) => n + 1)
		listeners.add(listener)
		return () => {
			listeners.delete(listener)
		}
	}, [])
	return current
}

/** The dialog's styles, built on first use, never while the script loads. */
let styles: Record<string, any> | undefined

function getStyles(): Record<string, any> {
	if (styles) return styles
	try {
		styles = StyleSheet.create({
			backdrop: {
				flex: 1,
				backgroundColor: 'rgba(0, 0, 0, 0.45)',
				alignItems: 'center',
				justifyContent: 'center',
				padding: 24,
			},
			// Glass: a translucent dark card with a hairline edge and a soft corner.
			card: {
				width: '100%',
				maxWidth: 420,
				borderRadius: 20,
				paddingVertical: 18,
				paddingHorizontal: 18,
				backgroundColor: 'rgba(30, 32, 38, 0.92)',
				borderWidth: StyleSheet.hairlineWidth,
				borderColor: 'rgba(255, 255, 255, 0.18)',
			},
			title: { color: '#ffffff', fontSize: 17, fontWeight: '700', marginBottom: 10 },
			line: { color: 'rgba(255, 255, 255, 0.92)', fontSize: 14, lineHeight: 20 },
			note: { color: 'rgba(255, 255, 255, 0.66)', fontSize: 13, marginTop: 12, lineHeight: 18 },
			buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },
			button: {
				paddingVertical: 9,
				paddingHorizontal: 14,
				borderRadius: 12,
				backgroundColor: 'rgba(255, 255, 255, 0.14)',
				borderWidth: StyleSheet.hairlineWidth,
				borderColor: 'rgba(255, 255, 255, 0.26)',
			},
			buttonPressed: { backgroundColor: 'rgba(255, 255, 255, 0.24)' },
			buttonText: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
		})
	} catch {
		styles = {}
	}
	return styles
}

/** Draws the dialog. Nothing at all when there is nothing to show. */
export function DialogHost() {
	const content = useDialog()
	if (!content) return null
	const styles = getStyles()
	const design = (Design ?? {}) as Any
	const AppText = usable(design.Text)
	const text = (style: Any, value: string, variant: string) =>
		AppText
			? createElement(AppText, { variant, color: 'text-strong' } as Any, value)
			: createElement(Text, { style }, value)

	const button = (action: DialogAction, key: string) =>
		createElement(
			Pressable,
			{
				key,
				accessibilityRole: 'button',
				accessibilityLabel: action.text,
				onPress: () => {
					log(`dialog: "${action.text}" pressed`)
					try {
						action.onPress?.()
					} finally {
						closeDialog()
					}
				},
				style: ({ pressed }: Any) => [styles.button, pressed && styles.buttonPressed],
			},
			text(styles.buttonText, action.text, 'body-md/semibold'),
		)

	const actions = [content.primary, content.secondary].filter(Boolean) as DialogAction[]

	return createElement(
		Modal as Any,
		{ visible: true, transparent: true, animationType: 'fade', onRequestClose: closeDialog },
		createElement(
			Pressable,
			{ style: styles.backdrop, onPress: closeDialog },
			createElement(
				Pressable,
				{ style: styles.card, onPress: () => {} },
				text(styles.title, content.title, 'body-lg/semibold'),
				content.lines.map((line, index) =>
					createElement(
						Text,
						{ key: `line-${index}`, style: styles.line },
						line,
					),
				),
				content.note ? text(styles.note, content.note, 'body-sm/normal') : null,
				actions.length
					? createElement(View, { style: styles.buttons }, ...actions.map((action, index) => button(action, `action-${index}`)))
					: null,
			),
		),
	)
}
