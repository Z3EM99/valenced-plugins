/*!
 * PC Settings for Valenced.
 *
 * Puts the server settings pages the mobile app leaves out into the category
 * they belong to, on the app's own server settings page.
 *
 * Four of them are real mobile screens that the app registers but does not
 * list: Soundboard, Access, App Directory and Server Web Page. They open inside
 * the app through the settings navigator. Safety Setup opens Moderation.
 * Delete Server is not a screen of its own - it is the danger row from
 * Overview, placed at the bottom of the Community group, or at the bottom of
 * Overview on a server with no Community.
 *
 * Nothing here reads the client at module scope. Every module lookup is lazy
 * and inside a try, and every row handler is guarded: a plugin that throws
 * while loading is switched off and forgotten by the client.
 */

const ID = 'com.z3em99.pc-settings'
const VERSION = '1.0.25'
const LOG_LIMIT = 60
const ROW_PREFIX = 'pc-settings:'

const lines = []

function log(line) {
	lines.push(new Date().toISOString().slice(11, 19) + ' ' + line)
	if (lines.length > LOG_LIMIT) lines.splice(0, lines.length - LOG_LIMIT)
}

function logText() {
	return lines.length > 0 ? lines.join('\n') : 'PC Settings: nothing logged yet.'
}

function noteError(where, error) {
	const failure = error && typeof error === 'object' ? error : null
	const message =
		(failure && failure.body && failure.body.message) ||
		(failure && failure.message) ||
		String(error)
	log(where + ' failed: ' + message)
}

/** The Valenced API, or undefined if it is not up yet. */
function V() {
	try {
		// biome-ignore lint: the runtime hands this in as a global
		return typeof valenced === 'undefined' ? undefined : valenced
	} catch {
		return undefined
	}
}

function toast(text) {
	try {
		const v = V()
		if (v) v.discord.actions.ToastActionCreators.open(ID, { text })
	} catch {
		// A toast that cannot be shown is not a failure.
	}
}

function copyLog() {
	try {
		const v = V()
		if (!v) return
		v.externals.ReactNativeClipboard.Clipboard.setString(logText())
		v.discord.actions.ToastActionCreators.open(ID + '.log', {
			text: 'Log copied',
		})
		log('log copied')
	} catch {
		// Nothing to copy to.
	}
}

/**
 * One row each. `match` decides which of the app's own groups it belongs in,
 * by the keys of the rows already there; `skipKeys` are the app's own rows for
 * the same screen, so nothing is drawn twice when the app already has it.
 */
const ROWS = [
	{
		id: 'soundboard',
		label: 'Soundboard',
		icon: 'SoundboardIcon',
		match: keys => has(keys, 'emoji') || has(keys, 'stickers'),
		skipKeys: ['soundboard'],
		section: 'SOUNDBOARD',
	},
	{
		id: 'access',
		label: 'Access',
		icon: 'KeyIcon',
		match: keys => has(keys, 'members') || has(keys, 'roles'),
		section: 'SECURITY',
	},
	{
		id: 'app-directory',
		label: 'App Directory',
		icon: 'AppsIcon',
		match: keys => has(keys, 'integrations'),
		afterKey: 'integrations',
		section: 'INTEGRATIONS',
	},
	{
		id: 'safety',
		label: 'Safety Setup',
		icon: 'ShieldUserIcon',
		match: keys => has(keys, 'moderation') || has(keys, 'automod') || has(keys, 'security'),
		section: 'MODERATION',
	},
	{
		id: 'web-page',
		label: 'Server Web Page',
		icon: 'GlobeEarthIcon',
		match: keys => has(keys, 'overview'),
		section: 'GUILD_SPACE',
	},
	{
		id: 'delete',
		label: 'Delete Server',
		icon: 'TrashIcon',
		danger: true,
		delete: true,
		last: true,
		// Bottom of Community. Overview only when there is no Community group
		// to put it in, so the row is never missing.
		match: keys =>
			has(keys, 'overview') ||
			has(keys, 'community-overview') ||
			has(keys, 'community-intro') ||
			has(keys, 'community'),
		section: 'OVERVIEW',
	},
]

function has(keys, key) {
	return keys.indexOf(key) !== -1
}

let lastGuildId = null
let lastGroupCount = 0
let renderCount = 0
let actions = null
let injected = 0

/** The guild whose settings are open. The store knows; the tree is the fallback. */
function currentGuildId() {
	try {
		const v = V()
		const store = v && v.discord.flux.Stores.GuildSettingsStore
		const id = store && typeof store.getGuildId === 'function' ? store.getGuildId() : null
		if (typeof id === 'string' && id) return id
	} catch {
		// Fall through to the tree.
	}
	return lastGuildId
}

/** The guild settings module that dispatches GUILD_SETTINGS_OPEN. */
function actionCreators() {
	if (actions) return actions
	const v = V()
	if (!v) return null
	const finders = v.modules.finders
	const paths = [
		'modules/guild_settings/GuildSettingsActionCreators.tsx',
		'modules/guild_settings/GuildSettingsActionCreators',
	]
	for (const path of paths) {
		try {
			const found = finders.lookupModuleWithImportedPath(path)
			const picked = pickOpen(found && found[0])
			if (picked) {
				actions = picked
				log('guild settings module found by path')
				return actions
			}
		} catch {
			// Try the next way.
		}
	}
	const attempts = [
		['open', 'init', 'close', 'setSection'],
		['open', 'close', 'setSection'],
		['open', 'deleteGuild'],
	]
	for (const props of attempts) {
		try {
			const found = finders.lookupModule(finders.filters.withProps(...props))
			const picked = pickOpen(found && found[0])
			if (picked) {
				actions = picked
				log('guild settings module found by props: ' + props.join(', '))
				return actions
			}
		} catch {
			// Try the next shape.
		}
	}
	log('guild settings module not found')
	return null
}

function pickOpen(mod) {
	if (!mod || typeof mod !== 'object') return null
	if (typeof mod.open === 'function') return mod
	if (mod.default && typeof mod.default.open === 'function') return mod.default
	return null
}

function openSection(section) {
	const guildId = currentGuildId()
	if (!guildId) {
		toast('Could not tell which server this is')
		return
	}
	const module = actionCreators()
	if (!module) {
		toast('Could not open the server settings')
		return
	}
	try {
		const result = module.open(guildId, section)
		if (result && typeof result.catch === 'function') {
			result.catch(error => noteError('opening ' + section, error))
		}
		log('opened ' + section)
	} catch (error) {
		noteError('opening ' + section, error)
		toast('Could not open that page')
	}
}


function press(spec) {
	try {
		if (spec.section && !hasScreen(spec.section)) {
			log('no screen for ' + spec.section)
			toast('That page is not in this build')
			return
		}
		if (spec.delete) {
			const module = actionCreators()
			const guildId = currentGuildId()
			if (module && typeof module.deleteGuild === 'function' && guildId) {
				try {
					const result = module.deleteGuild(guildId)
					if (result && typeof result.catch === 'function') {
						result.catch(error => noteError('deleteGuild', error))
					}
					log('pressed OVERVIEW via deleteGuild')
					return
				} catch (error) {
					noteError('deleteGuild', error)
				}
			}
			log('no deleteGuild action; trying the screen')
		}
		if (!pushScreen && !pushScreenLogged) {
			pushScreenLogged = true
			log('pushScreen: no')
		}
		if (spec.section && typeof pushScreen === 'function') {
			try {
				pushScreen(spec.section)
				log('pressed ' + spec.section + ' via pushScreen')
				return
			} catch (error) {
				noteError('pushScreen ' + spec.section, error)
			}
		}
		if (spec.section) {
			log('pressed ' + spec.section + ' via open')
			openSection(spec.section)
		}
	} catch (error) {
		noteError('row ' + spec.id, error)
	}
}

function iconFor(IconComponent, name) {
	try {
		const v = V()
		if (!IconComponent) return undefined
		const source = v && v.assets.getAssetIdByName(name)
		if (source == null) return undefined
		return v.react.React.createElement(IconComponent, { source })
	} catch {
		return undefined
	}
}

/** The icon component a row in this group already uses. */
function pickIconComponent(children) {
	for (const child of children) {
		try {
			const icon = child && child.props ? child.props.icon : null
			if (icon && icon.type) return icon.type
		} catch {
			// Keep looking.
		}
	}
	return null
}

function kindOf(node) {
	try {
		if (node === null) return 'null'
		if (typeof node !== 'object') return typeof node
		if (node.$$typeof) return String(node.$$typeof)
		return 'object'
	} catch {
		return 'unknown'
	}
}

function makeRow(Row, spec, IconComponent) {
	try {
		const v = V()
		if (!v) return null
		const props = {
			key: ROW_PREFIX + spec.id,
			label: spec.label,
			arrow: true,
			onPress: () => press(spec),
		}
		const icon = iconFor(IconComponent, spec.icon)
		if (icon) props.icon = icon
		if (spec.subLabel) props.subLabel = spec.subLabel
		if (spec.danger) props.variant = 'danger'
		return v.react.React.createElement(Row, props)
	} catch (error) {
		noteError('row ' + spec.id, error)
		return null
	}
}

function isElement(node) {
	return (
		!!node &&
		typeof node === 'object' &&
		node.$$typeof !== undefined &&
		typeof node.props === 'object' &&
		node.props !== null
	)
}

function isRow(node) {
	return isElement(node) && typeof node.props.label === 'string'
}

function childrenOf(node) {
	const children = node.props.children
	if (Array.isArray(children)) return children
	if (children === undefined || children === null) return []
	return [children]
}

/** Adds this group's rows, each in the place it belongs, and never twice. */
function addToGroup(group, guildId) {
	const v = V()
	const children = childrenOf(group).slice()
	if (children.length === 0) return group
	const keys = children.map(child => (typeof child.key === 'string' ? child.key : null))
	const communityOn = readCommunity(guildId) === true
	const isCommunity = isCommunityGroup(group, keys)
	const Row = children[0].type
	const IconComponent = pickIconComponent(children)
	if (!Row) {
		log('group "' + String(group.props.title || '') + '": first row has no component')
		return group
	}
	if (typeof Row !== 'function') log('row component is ' + kindOf(Row) + ', not a plain function')

	let added = 0
	for (const spec of ROWS) {
		try {
			// Delete Server is placed once, from the whole list, not per group.
			if (spec.delete) continue
			if (!spec.match(keys)) continue
			if (spec.section && !hasScreen(spec.section)) {
				log('no screen for ' + spec.section + '; that row is left out')
				continue
			}
			if (children.some(child => child.key === ROW_PREFIX + spec.id)) continue
			if (spec.skipKeys && spec.skipKeys.some(key => has(keys, key))) {
				log('the app already has a row for ' + spec.section + '; ' + spec.label + ' is left out')
				continue
			}
			const row = makeRow(Row, spec, IconComponent)
			if (!row) continue
			let at = children.length
			if (spec.afterKey) {
				const index = keys.lastIndexOf(spec.afterKey)
				if (index !== -1) at = index + 1
			}
			children.splice(at, 0, row)
			keys.splice(at, 0, ROW_PREFIX + spec.id)
			added += 1
		} catch (error) {
			noteError('group row ' + spec.id, error)
		}
	}
	if (added === 0) return group
	injected += added
	if (renderCount <= 1) log(added + ' row(s) added to "' + String(group.props.title || 'group') + '"')
	return v.react.React.cloneElement(group, {}, children)
}

/** Walks the landing tree and adds the rows to the groups it finds. */
function injectRows(node, guildId) {
	if (Array.isArray(node)) return node.map(child => injectRows(child, guildId))
	if (!isElement(node)) return node
	const props = node.props
	if (props.children === undefined || props.children === null) return node
	if (typeof props.children === 'function') return node

	let element = node
	const children = childrenOf(node)
	const walked = children.map(child => injectRows(child, guildId))
	if (walked.some((child, index) => child !== children[index])) {
		element = V().react.React.cloneElement(node, {}, walked)
	}
	const kids = childrenOf(element)
	if (kids.length > 0 && kids.every(isRow)) {
		lastGroupCount += 1
		return addToGroup(element, guildId)
	}
	return element
}

/** Wraps the landing screen the modal draws, so our rows ride along with it. */
function wrapScreens(result) {
	const screens = result && result.props ? result.props.screens : null
	if (!screens) return false
	readScreens(screens)
	const landing = screens.LANDING
	if (!landing || typeof landing.render !== 'function') return false
	if (landing.__pcSettings) return true

	const original = landing.render
	landing.render = function patchedRender(...args) {
		renderCount += 1
		const tree = original.apply(this, args)
		try {
			if (tree && tree.props && typeof tree.props.guildId === 'string') {
				lastGuildId = tree.props.guildId
			}
			readCommunity(lastGuildId || currentGuildId())

			lastGroupCount = 0
			const before = injected
			const out = injectRows(tree, lastGuildId)
			if (injected !== before && !groupLinesLogged) {
				groupLinesLogged = true
				log('rows: ' + (injected - before) + ' added across ' + lastGroupCount + ' group(s)')
			}
			return out
		} catch (error) {
			noteError('drawing the rows', error)
			return tree
		}
	}
	landing.__pcSettings = true
	log('server settings landing wrapped')
	return true
}

/** True while a server's settings are open. */
function settingsOpen() {
	try {
		const v = V()
		const store = v && v.discord.flux.Stores.GuildSettingsStore
		const id = store && typeof store.getGuildId === 'function' ? store.getGuildId() : null
		return typeof id === 'string' && id.length > 0
	} catch {
		return false
	}
}

/** True for the app's own Community group, by title or by the rows in it. */
function isCommunityGroup(group, keys) {
	try {
		const title = group && group.props ? String(group.props.title || '') : ''
		if (/community/i.test(title)) return true
	} catch {
		// Fall through to the keys.
	}
	return has(keys, 'community-overview') || has(keys, 'community-intro') || has(keys, 'community')
}

/** True for a group element: a node whose children are all rows. */
function isGroupish(node) {
	try {
		if (!isElement(node)) return false
		const rows = childrenOf(node)
		return rows.length > 0 && rows.every(isRow)
	} catch {
		return false
	}
}

/**
 * Delete Server sits at the bottom of the Community group on every server. When
 * the page draws no Community group, one is built from the last group's own
 * component and props with the title set to Community, and appended after the
 * last group. If that cannot be built, the row goes to the end of the last
 * group instead, so it is never at the top and never missing.
 */
function placeDeleteRow(element) {
	const v = V()
	if (!v) return element
	const kids = childrenOf(element)
	const at = kids.map((child, index) => (isGroupish(child) ? index : -1)).filter(index => index !== -1)
	if (at.length === 0) return element

	const communityIndex = at.filter(index =>
		isCommunityGroup(kids[index], childrenOf(kids[index]).map(child => child.key)),
	)[0]
	const communityRows = communityIndex === undefined ? [] : childrenOf(kids[communityIndex])
	const alreadyLast = communityRows.length > 0 && communityRows[communityRows.length - 1].key === ROW_PREFIX + 'delete'

	let deleteRow = null
	let cleaned = kids
	if (!alreadyLast) {
		cleaned = kids.map(child => {
			if (!isGroupish(child)) return child
			const rows = childrenOf(child)
			const index = rows.findIndex(row => row.key === ROW_PREFIX + 'delete')
			if (index === -1) return child
			deleteRow = rows[index]
			return v.react.React.cloneElement(child, {}, rows.filter((row, where) => where !== index))
		})
	}

	if (communityIndex !== undefined) {
		if (alreadyLast) return element
		const rows = childrenOf(cleaned[communityIndex])
		if (!deleteRow) {
			const spec = ROWS.filter(candidate => candidate.delete)[0]
			if (!spec) return element
			deleteRow = makeRow(rows[0].type, spec, pickIconComponent(rows))
			if (!deleteRow) return element
		}
		cleaned[communityIndex] = v.react.React.cloneElement(cleaned[communityIndex], {}, rows.concat([deleteRow]))
		if (renderCount <= 1) log('Delete Server at the bottom of "' + String(kids[communityIndex].props.title || 'Community') + '"')
		return v.react.React.cloneElement(element, {}, cleaned)
	}

	const lastIndex = at[at.length - 1]
	const lastRows = childrenOf(cleaned[lastIndex])
	if (!deleteRow) {
		const spec = ROWS.filter(candidate => candidate.delete)[0]
		if (!spec) return element
		deleteRow = makeRow(lastRows[0].type, spec, pickIconComponent(lastRows))
		if (!deleteRow) return element
	}

	try {
		const props = Object.assign({}, cleaned[lastIndex].props, {
			key: ROW_PREFIX + 'community',
			title: 'Community',
		})
		const group = v.react.React.cloneElement(cleaned[lastIndex], props, [deleteRow])
		if (isElement(group)) {
			const next = cleaned.slice()
			next.splice(lastIndex + 1, 0, group)
			if (renderCount <= 1) log('Delete Server in the Community group')
			return v.react.React.cloneElement(element, {}, next)
		}
	} catch (error) {
		noteError('Community group for Delete Server', error)
	}

	cleaned[lastIndex] = v.react.React.cloneElement(cleaned[lastIndex], {}, lastRows.concat([deleteRow]))
	if (renderCount <= 1) log('Delete Server at the bottom of "' + String(cleaned[lastIndex].props.title || 'the last group') + '"')
	return v.react.React.cloneElement(element, {}, cleaned)
}

let registered = null
let pushScreen = null
let pushScreenLogged = false
let communityOn = null
let communityLogged = false

/** The screens the client actually registers, straight from the modal. */
let screensLogged = false

function readScreens(screens) {
	try {
		const keys = Object.keys(screens)
		registered = keys
		if (screensLogged) return
		screensLogged = true
		const mine = ['SOUNDBOARD', 'SECURITY', 'INTEGRATIONS', 'MODERATION', 'GUILD_SPACE', 'OVERVIEW']
		log('screens: ' + keys.length + ' registered, of the ones used here: ' + mine.filter(key => keys.indexOf(key) !== -1).join(', '))
	} catch (error) {
		noteError('reading screens', error)
	}
}

/** The settings navigator's own pushScreen, if the landing exposes it. */
function readPushScreen(node) {
	try {
		if (pushScreen) return
		if (Array.isArray(node)) {
			for (const child of node) readPushScreen(child)
			return
		}
		if (!isElement(node)) return
		if (typeof node.props.pushScreen === 'function') {
			pushScreen = node.props.pushScreen
		} else {
			readPushScreen(childrenOf(node))
		}
		if (pushScreen && !pushScreenLogged) {
			pushScreenLogged = true
			log('pushScreen: yes')
		}
	} catch {
		// Keep looking.
	}
}

/** Whether this server has Community enabled, read fresh every time. */
function readCommunity(guildId) {
	try {
		const v = V()
		const store = v && v.discord.flux.Stores.GuildStore
		const guild = store && typeof store.getGuild === 'function' && guildId ? store.getGuild(guildId) : null
		const features = guild && guild.features
		let has = false
		if (features) {
			has = typeof features.has === 'function' ? features.has('COMMUNITY') : String(features).indexOf('COMMUNITY') !== -1
		}
		communityOn = has
		if (!communityLogged) {
			communityLogged = true
			log('community: ' + (has ? 'yes' : 'no'))
		}
		return has
	} catch (error) {
		noteError('reading community', error)
		return false
	}
}

function hasScreen(section) {
	return !registered || registered.indexOf(section) !== -1
}


/** Called at the start of the landing's groups, once per render. */


/** A group is an element whose children are all rows. */


/**
 * Moves the Delete Server row out of its group and below every group. Returns
 * the new element, or null when it cannot be done - in which case the caller
 * keeps the element it already has, with the row still in its group.
 */


let groupLinesLogged = false

const touched = typeof WeakSet === 'function' ? new WeakSet() : null

/** True for the settings list: a container whose children are all groups. */
function isSettingsList(element) {
	const kids = childrenOf(element)
	if (kids.filter(isGroupish).length < 2) return false
	// The landing's own list always holds the app's Overview row. Discord's own
	// setup screens have groups of rows too, and none of them do.
	return kids.some(group => childrenOf(group).some(row => row.key === 'overview'))
}

function maybeInject(element) {
	if (!settingsOpen()) {
		renderCount = 0
		return element
	}
	if (!isElement(element)) return element
	try {
		if (!pushScreen && typeof element.props.pushScreen === 'function') {
			pushScreen = element.props.pushScreen
			if (!pushScreenLogged) {
				pushScreenLogged = true
				log('pushScreen: yes')
			}
		}
	} catch {
		// Not this element.
	}
	try {
		if (!isSettingsList(element)) return element
		if (touched && touched.has(element)) return element
		if (touched) touched.add(element)
		const v = V()
		if (!v) return element
		const guildId = currentGuildId()
		const groups = childrenOf(element).map(child => (isGroupish(child) ? addToGroup(child, guildId) : child))
		const list = v.react.React.cloneElement(element, {}, groups)
		return placeDeleteRow(list)
	} catch (error) {
		noteError('drawing the rows', error)
		return element
	}
}

/**
 * The landing's render only hands back the landing element, not the rows it
 * draws, so the rows are added where they are made: at the JSX runtime.
 */
function hookRuntime(cleanup) {
	const v = V()
	if (!v) return
	let target = null
	try {
		const found = v.modules.finders.lookupModule(v.modules.finders.filters.withProps('jsx', 'jsxs'))
		target = (found && found[0]) || v.react.ReactJSXRuntime
	} catch {
		target = v.react.ReactJSXRuntime
	}
	if (!target) {
		log('jsx runtime not found')
		return
	}
	for (const key of ['jsx', 'jsxs']) {
		try {
			if (typeof target[key] !== 'function') continue
			cleanup(
				v.patcher.after(target, key, element => {
					try {
						return maybeInject(element)
					} catch (error) {
						noteError('jsx ' + key, error)
						return element
					}
				}),
			)
			log('hooked the jsx runtime (' + key + ')')
		} catch (error) {
			noteError('hooking ' + key, error)
		}
	}
}

let modalHooked = false

function hookModal(cleanup) {
	const v = V()
	if (!v) return
	const finders = v.modules.finders

	const apply = module => {
		if (modalHooked) return
		try {
			if (!module || typeof module.default !== 'function') {
				log('server settings modal: not a component yet')
				return
			}
			cleanup(
				v.patcher.after(module, 'default', result => {
					try {
						wrapScreens(result)
					} catch (error) {
						noteError('wrapping the settings modal', error)
					}
					return result
				}),
			)
			modalHooked = true
			log('server settings modal hooked')
		} catch (error) {
			noteError('hooking the settings modal', error)
		}
	}

	for (const path of ['modules/guild_settings/native/GuildSettingsModal.tsx']) {
		try {
			const found = finders.lookupModuleWithImportedPath(path)
			if (found && found[0] && typeof found[0].default === 'function') {
				apply(found[0])
				return
			}
		} catch {
			// Fall back to finding it by name.
		}
	}
	try {
		const unsubscribe = finders.getModules(
			finders.filters.withName('GuildSettingsModal'),
			apply,
			{ returnNamespace: true },
		)
		if (typeof unsubscribe === 'function') cleanup(unsubscribe)
	} catch (error) {
		noteError('finding the settings modal', error)
	}
}

/** Fallback for a build whose modal does not hand out its screens. */
function hookLanding(cleanup) {
	const v = V()
	if (!v) return
	let hooked = false
	const apply = module => {
		if (hooked) return
		try {
			if (!module || typeof module.default !== 'function') return
			cleanup(
				v.patcher.after(module, 'default', tree => {
					try {
						if (tree && tree.props && typeof tree.props.guildId === 'string') {
							lastGuildId = tree.props.guildId
						}
						lastGroupCount = 0
						const before = injected
						const out = injectRows(tree, lastGuildId)
						if (injected !== before) {
							log('fallback: ' + lastGroupCount + ' row group(s) found, ' + (injected - before) + ' row(s) added')
						}
						return out
					} catch (error) {
						noteError('landing fallback', error)
						return tree
					}
				}),
			)
			hooked = true
			log('landing component hooked as a fallback')
		} catch (error) {
			noteError('hooking the landing', error)
		}
	}
	try {
		const unsubscribe = v.modules.finders.getModules(
			v.modules.finders.filters.withName('GuildSettingsModalLanding'),
			apply,
			{ returnNamespace: true },
		)
		if (typeof unsubscribe === 'function') cleanup(unsubscribe)
	} catch (error) {
		noteError('finding the landing', error)
	}
}

function SettingsComponent() {
	try {
		const v = V()
		if (!v) return null
		const React = v.react.React
		const RN = v.react.ReactNative
		const D = v.discord.design.Design
		return React.createElement(
			RN.ScrollView,
			{ style: { flex: 1 }, contentContainerStyle: { paddingVertical: 20 } },
			React.createElement(
				D.Stack,
				{ spacing: 20 },
				React.createElement(
					D.TableRowGroup,
					null,
					React.createElement(D.TableRow, {
						label: 'Copy log',
						onPress: copyLog,
					}),
				),
			),
		)
	} catch (error) {
		noteError('settings page', error)
		return null
	}
}

const definition = {
	start(api) {
		try {
			log('PC Settings ' + VERSION + ' started')
			const cleanup = api && typeof api.cleanup === 'function' ? api.cleanup : () => {}
			hookModal(cleanup)
			hookLanding(cleanup)
			hookRuntime(cleanup)
			if (!modalHooked) log('no modal hook yet; the fallback carries the rows')
		} catch (error) {
			noteError('start', error)
		}
	},
	SettingsComponent,
}

export default typeof plugin === 'function' ? plugin(definition) : definition
