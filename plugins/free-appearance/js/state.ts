export interface CustomTheme {
	/** Gradient colours, top to bottom, as hex strings. */
	colors: string[]
	gradientAngle: number
	baseMix: number
	baseTheme: string
}

export interface Settings {
	enabled: boolean
	/** Last colour theme picked in Appearance, kept so it can be put back on start. */
	preset: number | false
	/** A theme built here in the plugin, shown in Appearance next to the presets. */
	custom: CustomTheme | false
	/** Paint the Settings screens with the theme colour as well. */
	paintSettings: boolean
}

export type PatchState = 'waiting' | 'ready' | 'missing' | 'error'

export interface Status {
	catalog: PatchState
	themePicker: PatchState
	themeActions: PatchState
	themeSetting: PatchState
	themeSource: PatchState
	syncGuard: PatchState
	themeKeeper: PatchState
	settingsPaint: PatchState
	lastPreset: number | false
	note: string
}

/** What the patches found on this build, so the settings screen can say it plainly. */
export const status: Status = {
	catalog: 'waiting',
	themePicker: 'waiting',
	themeActions: 'waiting',
	themeSetting: 'waiting',
	themeSource: 'waiting',
	syncGuard: 'waiting',
	themeKeeper: 'waiting',
	settingsPaint: 'waiting',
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

/** Filled in by the plugin's start(), so the settings screen can apply a theme straight away. */
export const runtime: { apply?: () => void; restore?: () => void } = {}
