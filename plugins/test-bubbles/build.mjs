/*
 * Local build, matching the shape the repo's own build produces and that the
 * client loads: one script whose value is the module's exports object, with the
 * plugin options on `default`.
 *
 * Every client module the script imports is left out of the bundle and read from
 * the `valenced` object the client puts on the global scope, which is how the
 * shipped Floating Bubbles bundle does it. The names below are the same ones that
 * bundle carries.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const OUT = 'js/index.js'

async function loadEsbuild() {
	const candidates = [
		process.env.ESBUILD_MODULE,
		'/usr/lib/node_modules/tsx/node_modules/esbuild/lib/main.js',
		'./node_modules/esbuild/lib/main.js',
		'esbuild',
	].filter(Boolean)

	const problems = []
	for (const candidate of candidates) {
		try {
			const loaded = await import(candidate)
			const api = loaded?.build ? loaded : loaded?.default
			if (typeof api?.build === 'function') return api
			problems.push(`${candidate}: no build export`)
		} catch (error) {
			problems.push(`${candidate}: ${error?.message ?? error}`)
		}
	}

	throw new Error(`esbuild not found\n${problems.join('\n')}`)
}

/** One virtual module per client module: the named exports the script asks for, read off `valenced`. */
const CLIENT_MODULES = {
	'@valenced/discord/flux': { from: 'valenced.discord.flux', names: ['Stores'] },
	'@valenced/modules/finders': {
		from: 'valenced.modules.finders',
		names: ['getModules', 'lookupModule', 'lookupModules'],
	},
	'@valenced/modules/finders/filters': { from: 'valenced.modules.finders.filters', names: ['withProps'] },
	'@valenced/discord/utils/modules/finders': {
		from: 'valenced.discord.utils.modules.finders',
		names: ['lookupModuleWithImportedPath'],
	},
	'@valenced/discord/actions': { from: 'valenced.discord.actions', names: ['ToastActionCreators'] },
	'@valenced/externals/react-native-clipboard': {
		from: 'valenced.externals.ReactNativeClipboard',
		names: ['Clipboard'],
	},
	'@valenced/modules/native': { from: 'valenced.modules.native', names: ['callNativeMethod'] },
	'react': {
		from: 'valenced.react.React',
		names: ['useCallback', 'useEffect', 'useRef', 'useState'],
	},
	'react-native': {
		from: 'valenced.react.ReactNative',
		names: ['AppState', 'Image', 'Pressable', 'ScrollView', 'StyleSheet', 'Switch', 'Text', 'TextInput', 'View'],
	},
	'react/jsx-runtime': {
		from: 'valenced.react.ReactJSXRuntime',
		names: ['Fragment', 'jsx', 'jsxs'],
	},
}

function clientModules() {
	return {
		name: 'valenced-client-modules',
		setup(build) {
			build.onResolve({ filter: /.*/ }, (args) => {
				if (CLIENT_MODULES[args.path]) return { path: args.path, namespace: 'valenced' }
				return null
			})
			build.onLoad({ filter: /.*/, namespace: 'valenced' }, (args) => {
				const entry = CLIENT_MODULES[args.path]
				// Every binding is read inside its own try, so a client module that is not up yet,
				// is missing, or throws on read leaves the name undefined instead of taking the
				// whole script down while the client is evaluating it. A script that throws there
				// is a plugin the client disables and saves off, which is what he was seeing.
				const source = entry.names
					.map(
						(name) =>
							`export const ${name} = (() => { try { return ${entry.from}.${name} } catch { return undefined } })();`,
					)
					.join('\n')
				return { contents: source, loader: 'js' }
			})
		},
	}
}

const { build } = await loadEsbuild()
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'))

await build({
	entryPoints: ['js/index.tsx'],
	bundle: true,
	format: 'iife',
	globalName: 'TestModule',
	outfile: OUT,
	jsx: 'automatic',
	target: 'es2020',
	minify: true,
	legalComments: 'none',
	logLevel: 'warning',
	plugins: [clientModules()],
})

const body = readFileSync(OUT, 'utf8')
writeFileSync(OUT, `(function(){${body}\nreturn TestModule})()`)
console.log('built', OUT, `(version ${manifest.version})`)
