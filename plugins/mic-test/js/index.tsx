import SettingsComponent from './settings'

export default plugin({
	start({ logger }) {
		logger.log('Mic Test is ready')
	},
	SettingsComponent,
})
