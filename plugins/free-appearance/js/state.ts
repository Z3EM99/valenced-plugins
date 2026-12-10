export interface Settings {
	enabled: boolean
	/** Last colour theme picked in Appearance, kept so it can be put back on start. */
	preset: number | false
}

export type PatchState = 'waiting' | 'ready' | 'missing' | 'error'

export interface Status {
	catalog: PatchState
	themePicker: PatchState
	themeActions: PatchState
	syncGuard: PatchState
	lastPreset: number | false
	note: string
}

/** What the patches found on this build, so the settings screen can say it plainly. */
export const status: Status = {
	catalog: 'waiting',
	themePicker: 'waiting',
	themeActions: 'waiting',
	syncGuard: 'waiting',
	lastPreset: false,
	note: '',
}

export const statusLabel = (state: PatchState) => {
	switch (state) {
		case 'ready':
			return 'Found'
		case 'missing':
			return 'Not found'
		case 'error':
			return 'Failed'
		default:
			return 'Waiting'
	}
}
