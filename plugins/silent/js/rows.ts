/*
 * Part of Silent, which is free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 */
import type { Settings } from './store'

/** One feature switch: what the settings page and the quick sheet both show. */
export interface FeatureRow {
	key: keyof Settings
	title: string
	description: string
	/** Discord icon names to try, in order; the first that exists is drawn. */
	icons: string[]
}

export const FEATURE_ROWS: FeatureRow[] = [
	{
		key: 'edit',
		title: 'Silent Edit',
		description: 'Edit without showing (edited).',
		icons: ['PencilIcon'],
	},
	{
		key: 'leave',
		title: 'Silent Leave',
		description: 'Leave group DMs silently.',
		icons: ['DoorExitIcon', 'DoorIcon'],
	},
	{
		key: 'typing',
		title: 'Silent Typing',
		description: 'Hide the typing indicator.',
		icons: ['KeyboardIcon'],
	},
	{
		key: 'mentions',
		title: 'Silent Mentions',
		description: 'Mention someone without a ping.',
		icons: ['AtIcon'],
	},
	{
		key: 'messages',
		title: 'Silent Messages',
		description: 'Send a message without a ping.',
		icons: ['ChatBubbleIcon', 'MessageIcon', 'BellSlashIcon'],
	},
	{
		key: 'call',
		title: 'Silent Call',
		description: 'Call someone without ringing.',
		icons: ['PhoneCallIcon', 'CallIcon'],
	},
]

export const QUICK_ROW: FeatureRow = {
	key: 'quick',
	title: 'Quick button',
	description: 'A Silent button in the chat bar that opens these switches.',
	icons: ['AddCircleIcon', 'PlusIcon', 'SettingsIcon'],
}
