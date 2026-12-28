/*
 * Part of Custom Profile, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 */
import { Linking } from 'react-native'

export async function openSafeLink(url: string): Promise<void> {
	try {
		await Linking.openURL(url)
	} catch {
		// Nothing to do when the system will not open it.
	}
}
