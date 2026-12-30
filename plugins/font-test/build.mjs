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

/*
 * The one client module the bundle imports by name is the JSX runtime, and it is read when an
 * element is drawn, never when the script is loaded: the client evaluates the script before its
 * jsx runtime exists (`export let` in @valenced/react, undefined until Discord's own jsx runtime
 * module is found), so a read at load time would freeze undefined for the life of the plugin.
 */
function clientModules() {
	return {
		name: 'valenced-client-modules',
		setup(build) {
			build.onResolve({ filter: /^react\/jsx-runtime$/ }, (args) => ({ path: args.path, namespace: 'valenced' }))
			build.onLoad({ filter: /.*/, namespace: 'valenced' }, () => {
				const source = `
const runtime = () => {
	try {
		return valenced.react.ReactJSXRuntime
	} catch {
		return undefined
	}
}
export const Fragment = Symbol.for('valenced.fragment')
export const jsx = (type, props, key) => {
	const r = runtime()
	if (!r || typeof r.jsx !== 'function') return null
	return r.jsx(type === Fragment ? r.Fragment : type, props, key)
}
export const jsxs = (type, props, key) => {
	const r = runtime()
	if (!r || typeof r.jsxs !== 'function') return null
	return r.jsxs(type === Fragment ? r.Fragment : type, props, key)
}
`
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
