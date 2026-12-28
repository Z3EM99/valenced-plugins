/*
 * Local build, matching the shape the repo's own build produces and that the
 * client loads: one script whose value is the module's exports object, with the
 * plugin options on `default`. The repo build gets there with rolldown; this does
 * the same with esbuild and a wrapper that returns the exports.
 */
import { build } from '/workspace/tools/node_modules/esbuild/lib/main.js'
import { readFileSync, writeFileSync } from 'node:fs'

const OUT = 'js/index.js'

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
	minify: true,
	legalComments: 'none',
	logLevel: 'warning',
})

const body = readFileSync(OUT, 'utf8')
writeFileSync(OUT, `(function(){${body}\nreturn MessageBubblesModule})()`)
console.log('built', OUT)
