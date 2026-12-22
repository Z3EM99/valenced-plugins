import { log } from './log'

/**
 * Finding Discord's own sign-in screens from the sign-in screen itself.
 *
 * The screen is handed its navigator as a prop, and that navigator knows the
 * names of every screen in the sign-in stack. The names are read from the
 * navigator rather than guessed, because a wrong name would leave the user on a
 * screen whose buttons do nothing.
 */

export interface Targets {
	login?: string
	register?: string
}

export interface Found {
	targets: Targets
	names: string[]
	/** Where the names came from, so the log can say why a search found nothing. */
	source: string
}

export function findTargets(nav: any): Found {
	const names: string[] = []

	const collect = (state: any, depth: number) => {
		if (!state || depth > 4) return
		if (Array.isArray(state.routeNames)) {
			for (const name of state.routeNames) {
				if (typeof name === 'string' && !names.includes(name)) names.push(name)
			}
		}
		for (const route of Array.isArray(state.routes) ? state.routes : []) {
			if (route?.state) collect(route.state, depth + 1)
		}
	}

	const remember = (list: any) => {
		for (const name of Array.isArray(list) ? list : []) {
			if (typeof name === 'string' && !names.includes(name)) names.push(name)
		}
	}

	try {
		collect(nav?.getState?.(), 0)
		// A navigator does not always answer getState with route names: some expose
		// them directly, some only through the root or the focused route. Ask all of
		// them, because the names are the only way to know what to open.
		collect(nav?.getRootState?.(), 0)
		collect(nav?.getParent?.()?.getState?.(), 0)
		remember(nav?.routeNames)
		remember(nav?.getRouteNames?.())
		const focused = nav?.getFocusedRoute?.() ?? nav?.getCurrentRoute?.()
		if (typeof focused?.name === 'string' && !names.includes(focused.name)) names.push(focused.name)
	} catch {
		// A navigator that will not say leaves the names empty.
	}

	// A screen whose navigator is missing or silent names nothing at all, and then
	// the finder has no name to match. The usual names are tried instead, so the
	// search has something to look for and the log can say where they came from.
	const named = names.length > 0
	const source = named ? 'the navigator' : 'the usual names (the navigator named nothing)'
	if (!named) remember(['Login', 'LogIn', 'Log In', 'SignIn', 'Sign In', 'Register', 'SignUp', 'Sign Up', 'CreateAccount', 'Welcome'])

	const pick = (pattern: RegExp) => names.find(name => pattern.test(name))
	return {
		targets: {
			login: pick(/^(login|signin|sign_in)$/i) ?? pick(/log.?in|sign.?in/i),
			register: pick(/^(register|signup|sign_up)$/i) ?? pick(/register|sign.?up/i),
		},
		names,
		source,
	}
}

/** Ask the navigator for one of Discord's screens. */
export function go(nav: any, name: string | undefined): boolean {
	if (!nav || !name) return false
	try {
		nav.navigate(name)
		log(`opened ${name}`)
		return true
	} catch (error) {
		log(`could not open ${name}: ${(error as any)?.message ?? String(error)}`)
		return false
	}
}
