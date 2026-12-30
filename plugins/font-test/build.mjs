/*
 * Local build of Font Test, matching the shape the repo's own build produces and the client loads:
 * one script whose value is the module's exports object, with the plugin options on `default`.
 *
 * Every client module is read off the `valenced` global inside its own try, so a module that is
 * missing, not up yet, or throwing on read leaves the name undefined instead of taking the script
 * down while the client is evaluating it. A script that throws there is a plugin the client
 * disables and saves off, which is the reload bug he reported.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const OUT = 'index.js'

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

const CLIENT_MODULES = {
	react: { from: 'valenced.react.React', names: ['Component', 'useMemo', 'useState'] },
	'react/jsx-runtime': { from: 'valenced.react.ReactJSXRuntime', names: ['Fragment', 'jsx', 'jsxs'] },
	'react-native': {
		from: 'valenced.react.ReactNative',
		names: ['Image', 'Pressable', 'ScrollView', 'StyleSheet', 'Text', 'TextInput', 'View'],
	},
	'@valenced/components/Page': { from: 'valenced.components.Page', default: true, names: [] },
	'@valenced/discord/flux': { from: 'valenced.discord.flux', names: ['Stores'] },
	'@valenced/modules/native': { from: 'valenced.modules.native', names: ['callNativeMethodSync'] },
	'@valenced/plugins/constants': { from: 'valenced.plugins.constants', names: ['pluginDistDirFor'] },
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
				const lines = entry.names.map(
					(name) =>
						`export const ${name} = (() => { try { return ${entry.from}.${name} } catch { return undefined } })();`,
				)
				if (entry.default) {
					lines.push(`const fallback = (() => { try { return ${entry.from} } catch { return undefined } })();`)
					lines.push('export default fallback;')
				}
				return { contents: lines.join('\n'), loader: 'js' }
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
	globalName: 'FontTestModule',
	outfile: OUT,
	jsx: 'automatic',
	target: 'es2020',
	minify: true,
	legalComments: 'none',
	logLevel: 'warning',
	plugins: [clientModules()],
})

const body = readFileSync(OUT, 'utf8')
writeFileSync(OUT, `(function(){${body}\nreturn FontTestModule})()`)
console.log('built', OUT, `(version ${manifest.version})`)
