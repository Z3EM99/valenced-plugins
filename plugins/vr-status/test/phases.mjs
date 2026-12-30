/*
 * The client evaluates plugin bundles at startup, before the `init` phase, when
 * some of its APIs are not there yet. Anything captured at module load has to
 * survive that: `discord.flux` is documented as available only from `init`.
 */
import { copyFileSync } from 'node:fs'

const unhandled = []
process.on('unhandledRejection', error => unhandled.push(error))

globalThis.plugin = options => options
globalThis.valenced = {
	react: {
		React: { createElement: () => ({}), useState: v => [v, () => {}], useEffect: () => {} },
		ReactNative: { Linking: {}, AppState: {} },
	},
	discord: {
		// Before init, reading this is not allowed.
		get flux() {
			throw new Error('discord.flux is not available before the init phase')
		},
		design: { Design: {} },
		actions: {},
	},
	components: {},
	externals: {},
}

copyFileSync('test/bundle.cjs', 'test/phases-bundle.cjs')
let failure = null
try {
	await import('./phases-bundle.cjs')
} catch (error) {
	failure = error
}

console.log(failure ? `FAIL the bundle threw at load: ${failure.message}` : 'ok   the bundle loads before init')
console.log(failure ? 'FAILED' : 'ALL PASS')
process.exit(failure ? 1 : 0)
