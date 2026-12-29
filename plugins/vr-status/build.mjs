/*
 * Local build: one script whose value is the module's exports object, with the
 * plugin options on `default`, which is the shape the client loads.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import * as esbuild from '/tmp/build/node_modules/esbuild/lib/main.js'

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'))

await esbuild.build({
	entryPoints: ['js/index.tsx'],
	bundle: true,
	format: 'iife',
	globalName: 'VRStatusModule',
	outfile: 'js/index.js',
	jsx: 'transform',
	jsxFactory: 'React.createElement',
	jsxFragment: 'React.Fragment',
	target: 'es2020',
	define: { __VR_STATUS_VERSION__: JSON.stringify(String(manifest.version ?? '')) },
	minify: false,
	legalComments: 'none',
	logLevel: 'warning',
})

const body = readFileSync('js/index.js', 'utf8')
writeFileSync('js/index.js', `(function(){${body}\nreturn VRStatusModule})()`)
console.log('built js/index.js', `(version ${manifest.version})`)
