import { readFileSync } from 'node:fs'
const opened = []
globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{}' })
const React = { createElement: (type, props, ...children) => ({ type, props, children }), useState: v => [v, () => {}], useEffect: () => {}, Fragment: 'F' }
globalThis.plugin = o => o
globalThis.valenced = {
	react: { React, ReactNative: { Linking: { openURL: async u => opened.push(u) } } },
	discord: { design: { Design: { Stack: 'Stack', TableRow: 'TableRow', TableRowGroup: 'Group', TextField: 'TextField', Button: 'Button' } }, actions: { ToastActionCreators: { open() {} } } },
	components: { Page: 'Page', TableRowAssetIcon: 'Icon' },
	externals: { ReactNativeClipboard: { Clipboard: { setString() {}, getString: () => '' } } },
}
const options = eval(readFileSync('js/index.js', 'utf8'))
const store = { cache: {}, loaded: true, use() {}, async get() { return {} }, async set() {} }
const tree = options.default.SettingsComponent({ api: { jsonStorage: store } })
const show = (node, depth = 0) => {
	if (!node || typeof node !== 'object') return
	const label = node.props?.label ? ` "${node.props.label}"` : ''
	const sub = node.props?.subLabel ? ` (${node.props.subLabel})` : ''
	const ph = node.props?.placeholder ? ` [${node.props.placeholder}]` : ''
	const txt = node.props?.text ? ` "${node.props.text}"` : ''
	console.log('  '.repeat(depth) + String(node.type) + label + sub + ph + txt)
	for (const child of node.children ?? []) Array.isArray(child) ? child.forEach(c => show(c, depth + 1)) : show(child, depth + 1)
}
show(tree)
