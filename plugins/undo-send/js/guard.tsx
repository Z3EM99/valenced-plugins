/*
 * Part of Undo Send, which is free software under the GNU General Public
 * License, version 3 or later. See the LICENSE file at the repository root.
 *
 * A wall between the chip and the rest of the chat.
 *
 * The chip is drawn inside Discord's message bar, so anything it throws while
 * React is drawing it would take the whole chat screen down, which is what 1.0.0
 * did. A boundary is React's own answer to that: the throw stops here, the chip
 * disappears, the message bar draws its own tree as if the chip were never
 * there, and the log keeps the line that says what happened.
 */
import { Component } from 'react'
import { noteError } from './log'
import type { ReactNode } from 'react'

interface GuardState {
	failed: boolean
}

export class ChipGuard extends Component<
	{ children?: ReactNode },
	GuardState
> {
	state: GuardState = { failed: false }

	static getDerivedStateFromError(): GuardState {
		return { failed: true }
	}

	componentDidCatch(error: unknown): void {
		noteError('chip', error)
	}

	render(): ReactNode {
		if (this.state.failed) return null
		return this.props?.children ?? null
	}
}
