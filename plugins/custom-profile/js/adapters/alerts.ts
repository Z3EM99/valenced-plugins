/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Alert } from 'react-native'

export function showConfirmationAlert(options: {
	title?: string
	content?: string
	confirmText?: string
	cancelText?: string
	onConfirm?: () => void
}): void {
	Alert.alert(options.title ?? '', options.content ?? '', [
		{ text: options.cancelText ?? 'Cancel', style: 'cancel' },
		{ text: options.confirmText ?? 'OK', onPress: options.onConfirm },
	])
}
