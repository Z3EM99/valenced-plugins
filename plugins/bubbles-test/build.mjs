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

/**
 * One export, read from the client when it is used rather than when the script is loaded.
 *
 * The client evaluates the script before its own modules are up - react's jsx runtime is an
 * `export let` that stays undefined until Discord's jsx runtime module is found - so a read at load
 * time freezes undefined for the life of the plugin, and the page or the picker then draws nothing.
 * A function-shaped proxy forwards calls, property reads and construction to whatever the client
 * has at that moment; a function taken off it is bound to its owner once and cached, so a component
 * keeps the same identity between renders.
 */
function lazyExport(from, name) {
	const live = `(() => { try { return ${from} } catch { return undefined } })()`
	return `const ${name}$live = () => ${live}
const ${name}$pick = () => { const m = ${name}$live(); return m == null ? undefined : m.${name} }
const ${name}$bound = new Map()
export const ${name} = new Proxy(function () {}, {
	apply(_target, _this, args) {
		const f = ${name}$pick()
		if (typeof f !== 'function') return undefined
		return f(...args)
	},
	construct(_target, args) {
		const f = ${name}$pick()
		if (typeof f !== 'function') return {}
		return new f(...args)
	},
	get(_target, key) {
		if (key === LIVE) return ${name}$pick
		const owner = ${name}$pick()
		if (owner == null) return undefined
		const value = owner[key]
		if (typeof value !== 'function') return value
		const cached = ${name}$bound.get(key)
		if (cached && cached.owner === owner && cached.value === value) return cached.fn
		const fn = value.bind(owner)
		${name}$bound.set(key, { owner, value, fn })
		return fn
	},
})`
}

/**
 * The jsx runtime, read when an element is drawn; a fragment is swapped for the real one there.
 *
 * A component imported from the client arrives as a lazy token, so the type handed to React is
 * resolved here, at draw time: a client component is an object (a forwardRef) on some builds and a
 * function on others, and either has to reach React as itself.
 */
const JSX_RUNTIME = `
const runtime = () => {
	try {
		return valenced.react.ReactJSXRuntime
	} catch {
		return undefined
	}
}
const LIVE = Symbol.for('valenced.live')
const resolve = (type) => {
	try {
		if (type == null) return type
		const live = type[LIVE]
		return typeof live === 'function' ? (live() ?? type) : type
	} catch {
		return type
	}
}
export const Fragment = Symbol.for('valenced.fragment')
export const jsx = (type, props, key) => {
	const r = runtime()
	if (!r || typeof r.jsx !== 'function') return null
	const real = resolve(type)
	return r.jsx(real === Fragment ? r.Fragment : real, props, key)
}
export const jsxs = (type, props, key) => {
	const r = runtime()
	if (!r || typeof r.jsxs !== 'function') return null
	const real = resolve(type)
	return r.jsxs(real === Fragment ? r.Fragment : real, props, key)
}
`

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
				if (args.path === 'react/jsx-runtime') return { contents: JSX_RUNTIME, loader: 'js' }
				const source =
					"const LIVE = Symbol.for('valenced.live')\n" +
					entry.names.map((name) => lazyExport(entry.from, name)).join('\n')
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
