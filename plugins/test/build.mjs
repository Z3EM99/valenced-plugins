/*
 * Local build, matching the shape the repo's own build produces and that the
 * client loads: one script whose value is the module's exports object, with the
 * plugin options on `default`. The repo build gets there with rolldown; this does
 * the same with esbuild and a wrapper that returns the exports.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const OUT = 'js/index.js'

/**
 * esbuild, from wherever this machine keeps it.
 *
 * The path it used to be pinned to is one workspace's, and that workspace does not
 * exist on every machine this runs on. So: a path in ESBUILD_MODULE first, then the
 * old pinned path while it is still there, then the installed package by name.
 */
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

// The version is baked in from the manifest that ships beside this script, so the
// log can always name the build it is running even if the client hands the plugin
// no manifest at all. The harness checks the two agree.
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'))
const version = String(manifest.version ?? '')

await build({
	entryPoints: ['js/index.tsx'],
	bundle: true,
	format: 'iife',
	globalName: 'MessageBubblesModule',
	outfile: OUT,
	jsx: 'transform',
	jsxFactory: 'React.createElement',
	jsxFragment: 'React.Fragment',
	target: 'es2020',
	define: { __MESSAGE_BUBBLES_VERSION__: JSON.stringify(version) },
	minify: true,
	legalComments: 'none',
	logLevel: 'warning',
})

const body = readFileSync(OUT, 'utf8')
writeFileSync(OUT, `(function(){${body}\nreturn MessageBubblesModule})()`)
console.log('built', OUT, `(version ${version})`)
