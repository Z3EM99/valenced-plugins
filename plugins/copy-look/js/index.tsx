/**
 * Copy Look.
 *
 * The sheet opens from the ••• menu on any profile: the row sets the person, and
 * the sheet itself is hosted on the profile header, the way it always was, so it
 * still covers the profile it was opened from. The sheet only reads until Apply
 * is pressed.
 */
import { getModules } from '@valenced/modules/finders'
import { createFilterGenerator } from '@valenced/modules/finders/filters'
import { after } from '@valenced/patcher'
import { cloneElement } from 'react'
import SettingsComponent from './settings'
import { runLog } from './apply'
import { copyLookHost, patchProfileMenu } from './sheet-host'
import { DefaultSettings, type Settings, state } from './state'
import type { ReactElement, ReactNode } from 'react'

type Any = Record<string, any>
type Render = (...args: unknown[]) => ReactNode

// Some of Discord's elements carry an older $$typeof, which isValidElement rejects
function isElement(node: unknown): node is ReactElement<Any> {
	const candidate = node as { $$typeof?: unknown; props?: unknown } | null
	return (
		typeof candidate === 'object' &&
		candidate !== null &&
		candidate.$$typeof !== undefined &&
		typeof candidate.props === 'object'
	)
}

/** Adds the host that draws the sheet, and nothing else: no button on the header. */
function withHost(tree: ReactNode): ReactNode {
	try {
		if (!isElement(tree)) return tree
		const children = tree.props.children
		const list = Array.isArray(children)
			? children.slice()
			: children == null
				? []
				: [children]
		list.push(copyLookHost())
		return cloneElement(tree, undefined, ...list)
	} catch {
		return tree
	}
}

// withName cannot see through memo(), so the header is matched by the name the
// component keeps in either shape: a plain export, or a memo whose type carries
// the same name.
const withProfileHeader = createFilterGenerator(
	([name]: [string], _scope: unknown, exports: Any) =>
		(typeof exports?.default === 'function' && exports.default.name === name) ||
		(typeof exports?.type === 'function' && exports.type.name === name),
	([name]: [string]) => `z3em99.copy-look.named(${name})`,
) as unknown as (name: string) => any

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: DefaultSettings },

	start({ cleanup, plugin, jsonStorage }) {
		state.storage = jsonStorage as unknown as typeof state.storage

		if (plugin.startedLate) {
			plugin.requireReload()
			return
		}

		// A failure is worth a plugin error; a step that went right is not. Everything
		// goes in the Copy log, and only what actually broke reaches reportError.
		const seen = new Set<string>()
		const note = (line: string) => {
			try {
				// A line that repeats on every render says nothing new.
				if (seen.has(line)) return
				seen.add(line)
				runLog.push(line)
			} catch {
				// The log is a convenience; never let it stop start().
			}
		}
		const report = (line: string) => {
			note(line)
			try {
				plugin.reportError?.(`copy look: ${line}`)
			} catch {
				// Reporting is a convenience; never let it stop start().
			}
		}

		try {
			cleanup(
				getModules(
					withProfileHeader('UserProfilePrimaryInfo'),
					module => {
						const host = module as unknown as Record<string, Render>
						const key =
							typeof host.default === 'function'
								? 'default'
								: typeof host.type === 'function'
									? 'type'
									: null
						if (!key) return

						cleanup(after(host, key, tree => withHost(tree)))
						note('host on the profile header')
					},
					{ returnNamespace: true, max: 1 },
				),
			)
		} catch (error) {
			report(`header: ${String(error)}`)
		}

		// The way in: a row in the profile ••• menu, like Profile Actions.
		try {
			patchProfileMenu(cleanup, report, note)
		} catch (error) {
			report(`menu: ${String(error)}`)
		}
	},

	SettingsComponent,
})
