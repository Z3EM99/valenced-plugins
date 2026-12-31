/*!
 * PC Settings for Valenced.
 *
 * Puts the server settings pages the mobile app leaves out into the category
 * they belong to, on the app's own server settings page.
 *
 * Three of them are real mobile screens that the app registers but does not
 * list: Soundboard, Community Overview and Server Insights. They open inside
 * the app. Delete Server is not a screen of its own - it is the danger row
 * inside Overview - so its row opens Overview.
 *
 * Access, App Directory and Onboarding have no mobile screen at all. They open
 * the server's settings page in the browser instead.
 *
 * Server Web Page is not here on purpose: the app has no screen for it and
 * there is no settings page to send anyone to.
 *
 * Nothing here reads the client at module scope. Every module lookup is lazy
 * and inside a try, and every row handler is guarded: a plugin that throws
 * while loading is switched off and forgotten by the client.
 */

const ID = 'com.z3em99.pc-settings'
const VERSION = '1.0.17'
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
		id: 'community-overview',
		label: 'Community Overview',
		icon: 'TreehouseIcon',
		community: true,
		match: () => true,
		section: 'COMMUNITY',
	},
	{
		id: 'analytics',
		label: 'Server Insights',
		icon: 'AnalyticsIcon',
		community: true,
		match: () => true,
		section: 'ANALYTICS',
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

function openWeb(part) {
	const guildId = currentGuildId()
	if (!guildId) {
		toast('Could not tell which server this is')
		return
	}
	const url = 'https://discord.com/channels/' + guildId + '/settings/' + part
	try {
		const v = V()
		v.react.ReactNative.Linking.openURL(url)
		log('opened ' + part + ' in the browser')
	} catch (error) {
		noteError('browser ' + part, error)
		toast('Could not open the browser')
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
	const isOverview = has(keys, 'overview')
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
			// Delete Server: the bottom of Community, or the end of Overview when
			// this server draws no Community group at all.
			if (spec.delete) {
				const home = communityOn ? isCommunity : isOverview
				if (!home) continue
			} else if (spec.community) {
				// A community row belongs to the Community group by the group's own
				// name, not by the keys of the rows it happens to hold.
				if (!communityOn || !isCommunity) continue
			} else if (!spec.match(keys)) continue
			if (spec.community && !communityOn) continue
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
	// A row that stays in the list until the app is reloaded, for the case the
	// alert is missed.
	if (reloadNotice && isOverview && !children.some(child => child.key === ROW_PREFIX + 'reload')) {
		try {
			const notice = v.react.React.createElement(Row, {
				key: ROW_PREFIX + 'reload',
				label: 'Reload to show Community rows',
				arrow: false,
				onPress: () => promptReload(),
			})
			let at = children.length
			if (at > 0 && children[at - 1].key === ROW_PREFIX + 'delete') at -= 1
			children.splice(at, 0, notice)
			added += 1
		} catch (error) {
			noteError('reload row', error)
		}
	}
	if (added === 0) return group
	injected += added
	const firstRender = renderCount <= 1
	if (firstRender && children.some(child => child.key === ROW_PREFIX + 'delete')) {
		log('Delete Server at the bottom of ' + (isCommunity ? 'Community' : 'Overview'))
	}
	if (firstRender) log(added + ' row(s) added to "' + String(group.props.title || 'group') + '"')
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

let registered = null
let pushScreen = null
let pushScreenLogged = false
let communityOn = null
let communityValue = null
let pendingPrompt = false
let reloadNotice = false

const RELOAD_TEXT = 'Community is now on. Reload the app to show the Community rows.'

/**
 * Says it where he will see it. The toast is not shown by this client for a
 * plugin, so the system alert comes first, the client alert second, and the
 * toast only if neither exists. The row in the settings list stays either way.
 */
function promptReload() {
	const v = V()
	try {
		const RN = v && v.react && v.react.ReactNative
		if (RN && RN.Alert && typeof RN.Alert.alert === 'function') {
			RN.Alert.alert('PC Settings', RELOAD_TEXT)
			log('reload prompt via the system alert')
			return
		}
	} catch (error) {
		noteError('system alert', error)
	}
	try {
		const creators = v && v.discord && v.discord.actions && v.discord.actions.AlertActionCreators
		const Text = v && v.discord && v.discord.design && v.discord.design.Design && v.discord.design.Design.Text
		if (creators && typeof creators.openAlert === 'function' && Text) {
			creators.openAlert(ID + '.reload', v.react.React.createElement(Text, {}, RELOAD_TEXT))
			log('reload prompt via the client alert')
			return
		}
	} catch (error) {
		noteError('client alert', error)
	}
	toast(RELOAD_TEXT)
	log('reload prompt via the toast')
}

/**
 * The app builds its own Community group when it starts, so a server that
 * switches Community on can leave the rows out until the app reloads. If the
 * rows have not turned up shortly after the change, say so.
 */
function scheduleReloadPrompt() {
	pendingPrompt = true
	try {
		setTimeout(() => {
			pendingPrompt = false
			reloadNotice = true
			log('Community is on; asking for a reload')
			promptReload()
		}, 1500)
	} catch {
		// No timers: the rows will turn up on the next start anyway.
	}
}

/** The screens the client actually registers, straight from the modal. */
let screensLogged = false

function readScreens(screens) {
	try {
		const keys = Object.keys(screens)
		registered = keys
		if (screensLogged) return
		screensLogged = true
		const mine = ['SOUNDBOARD', 'SECURITY', 'INTEGRATIONS', 'MODERATION', 'COMMUNITY', 'ANALYTICS', 'GUILD_SPACE', 'OVERVIEW']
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
		if (communityValue === null) {
			communityValue = has
			log('community: ' + (has ? 'yes' : 'no'))
		} else if (communityValue !== has) {
			communityValue = has
			log('community: ' + (has ? 'yes' : 'no'))
			// The app builds its own Community group at start. If it does not turn
			// up on the next render, the rows need a reload to appear at all.
			if (has) scheduleReloadPrompt()
			else pendingPrompt = false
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

function maybeInject(element) {
	if (!settingsOpen()) {
		renderCount = 0
		groupLinesLogged = false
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
	const kids = childrenOf(element)
	if (kids.length === 0) return element
	if (kids.every(isRow)) {
		lastGroupCount += 1
		return addToGroup(element, currentGuildId())
	}
	return element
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
