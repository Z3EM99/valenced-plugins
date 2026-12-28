// Local build: the same shape as the repo's own build, one file out.
import { build } from '/workspace/tools/node_modules/esbuild/lib/main.js'

await build({
	entryPoints: ['js/index.tsx'],
	bundle: true,
	format: 'iife',
	outfile: 'js/index.js',
	jsx: 'transform',
	jsxFactory: 'React.createElement',
	jsxFragment: 'React.Fragment',
	target: 'es2020',
	minify: true,
	legalComments: 'none',
	logLevel: 'info',
})
