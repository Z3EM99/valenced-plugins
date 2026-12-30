/*
 * Local build, matching the shape the repo's own build produces and that the
 * client loads: one script whose value is the module's exports object, with the
 * plugin options on `default`.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const OUT = 'js/index.js'

/** esbuild, from wherever this machine keeps it. */
async function loadEsbuild() {
	const candidates = [
		process.env.ESBUILD_MODULE,
		'/workspace/tools/node_modules/esbuild/lib/main.js',
		'/usr/lib/node_modules/tsx/node_modules/esbuild/lib/main.js',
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

const { build } = await loadEsbuild()

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'))
const version = String(manifest.version ?? '')

await build({
	entryPoints: ['js/index.tsx'],
	bundle: true,
	format: 'iife',
	globalName: 'RoleProbeModule',
	outfile: OUT,
	jsx: 'transform',
	jsxFactory: 'React.createElement',
	jsxFragment: 'React.Fragment',
	target: 'es2020',
	define: { __ROLE_PROBE_VERSION__: JSON.stringify(version) },
	minify: true,
	legalComments: 'none',
	logLevel: 'warning',
})

const body = readFileSync(OUT, 'utf8')
writeFileSync(OUT, `(function(){${body}\nreturn RoleProbeModule})()`)
console.log('built', OUT, `(version ${version})`)
