package com.z3em99.testmessagebubbles

/**
 * Which messages the custom text colour is allowed to paint.
 *
 * The custom colour is a shader on the message's own paint, so it covers whatever colour the row
 * already carried - including the role colour another plugin put there for that author. "Mine"
 * keeps the colour to the reader's own messages, so everyone else keeps their role colour;
 * "everyone" paints every message.
 */
internal object TextScope {
    const val MINE = "mine"
    const val EVERYONE = "everyone"

    /** The scope a payload asks for. Anything unreadable falls back to the safe one. */
    fun parse(value: String?): String =
        if (value?.trim()?.lowercase() == EVERYONE) EVERYONE else MINE

    /** Whether the custom colour may paint a message written by this author. */
    fun paints(scope: String?, mine: Boolean): Boolean = parse(scope) == EVERYONE || mine

    /** What the settings page shows for a stored value. */
    fun label(scope: String?): String = if (parse(scope) == EVERYONE) "Everyone" else "My messages only"
}
