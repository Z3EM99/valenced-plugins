import SettingsComponent from './settings'
import { addVoiceSettingsEntry } from './voice-entry'

export default plugin({
	start({ cleanup, logger }) {
		logger.log('Mic Test is ready')
		addVoiceSettingsEntry(cleanup as any, (message: string) => logger.log(message))
	},
	SettingsComponent,
})
