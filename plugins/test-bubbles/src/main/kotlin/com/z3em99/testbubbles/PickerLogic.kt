package com.z3em99.testbubbles

/**
 * The picker's choices, kept out of the Android classes so they can be checked on their own.
 *
 * The script decides what is on offer: the tiles, the servers they belong to, and every server he is
 * in. This file decides only what the grid shows for a server and a search, and what the filter row
 * offers - both plain functions, with no view and no store behind them.
 */

/** One tile in the picker: the picture to draw, and the exact text a tap sends. */
internal data class Expression(
    val id: String,
    val name: String,
    val picture: String,
    val send: String,
    /** The server it belongs to; empty when the store did not say. */
    val guild: String = "",
)

/** A server the picker can be narrowed to. */
internal data class Guild(val id: String, val name: String)

/** One entry in the filter row: the server, and how many tiles it has in the tab on screen. */
internal data class GuildChip(val id: String, val name: String, val count: Int)

/**
 * The tiles the grid shows: this server's, or every server's, and this search.
 *
 * An empty [guild] means every server, and an empty [query] means no search. A tile with no server
 * of its own is only in the "every server" view, because it belongs to none of them.
 */
internal fun shownExpressions(all: List<Expression>, guild: String, query: String): List<Expression> {
	val needle = query.trim()
	if (guild.isEmpty() && needle.isEmpty()) return all
	return all.filter { tile ->
		(guild.isEmpty() || tile.guild == guild) &&
			(needle.isEmpty() || tile.name.contains(needle, ignoreCase = true))
	}
}

/**
 * The filter row: "All" first, then every server he is in, in the client's order.
 *
 * The servers come from the guild list, not from the tiles, so a server with nothing in this tab is
 * still there with a count of 0 - which is the whole reason the guild list is read separately.
 */
internal fun guildChips(all: List<Expression>, guilds: List<Guild>): List<GuildChip> {
	val counts = HashMap<String, Int>()
	for (tile in all) {
		if (tile.guild.isEmpty()) continue
		counts[tile.guild] = (counts[tile.guild] ?: 0) + 1
	}
	val out = ArrayList<GuildChip>(guilds.size + 1)
	out.add(GuildChip("", "All", all.count { it.guild.isNotEmpty() }))
	val known = HashSet<String>()
	for (guild in guilds) {
		if (!known.add(guild.id)) continue
		out.add(GuildChip(guild.id, guild.name, counts[guild.id] ?: 0))
	}
	return out
}
