package com.z3em99.stickersizetest

import org.json.JSONObject

/**
 * The picker's choices, kept out of the Android classes so they can be checked on their own.
 *
 * The script decides what is on offer: the tiles, the servers they belong to, and every server he is
 * in. This file decides only what the grid shows for a server and a search, and what the filter row
 * offers - both plain functions, with no view and no store behind them.
 */

/**
 * One tile in the picker.
 *
 * The script sends only what it read - the server, the id, the name and one flag - because building
 * a picture url and a send text for every emoji in every server was most of the payload and none of
 * it was needed for a tile nobody had scrolled to. Both are made here, when a tile is drawn or
 * tapped.
 */
internal data class Expression(
	val id: String,
	val name: String,
	val guild: String = "",
	val sticker: Boolean = false,
	val animated: Boolean = false,
	val extension: String = "png",
) {
	/** The picture the tile draws. */
	val picture: String
		get() = pictureAt(48)

	/**
	 * The same picture at the size the tile is drawn at.
	 *
	 * An emoji is served at the size it is asked for, so a tile the slider has grown would show a
	 * 48 pixel picture stretched over twice the room; the CDN's own sizes are picked from there. A
	 * sticker is served at its own size whatever is asked, so its url does not change.
	 */
	fun pictureAt(pixels: Int): String = if (sticker) {
		"https://cdn.discordapp.com/stickers/$id.$extension?size=160"
	} else {
		"https://cdn.discordapp.com/emojis/$id.${if (animated) "gif" else "png"}?size=${emojiSide(pixels)}"
	}

	/**
	 * The text a tap sends: the shapes an account without Nitro has to use, and the same shapes
	 * expressions.ts reads back out of a message so the panel draws what was sent.
	 */
	fun sendText(): String = if (sticker) {
		"https://media.discordapp.net/stickers/$id.$extension?size=160"
	} else {
		// An animated emoji is a GIF; .webp would send one still frame of it.
		"[$name](https://cdn.discordapp.com/emojis/$id.${if (animated) "gif" else "webp"}?size=48&name=${encodeName(name)})"
	}

	/**
	 * The real shape: an emoji as Discord's own markup, `<:name:id>` (`<a:name:id>` when it
	 * animates), and a sticker as just its id, which is what a sticker message carries. Sending
	 * either one needs Nitro, so the script tries this only when the setting asks for it and falls
	 * back to [sendText] when Discord refuses.
	 */
	fun realText(): String = if (sticker) id else "<${if (animated) "a" else ""}:$name:$id>"

	/**
	 * A tap, as the record the script reads: the link, the real text, and the sticker id when a
	 * sticker was tapped. One record for both settings, so the script - which knows the setting -
	 * picks the shape, and a change of setting never needs a new tap.
	 */
	fun pickedRecord(): String {
		val record = JSONObject()
		record.put("link", sendText())
		record.put("real", realText())
		if (sticker) record.put("sticker", id)
		return record.toString()
	}
}

/** The emoji CDN's sizes: the smallest one at or above what the tile is drawn at. */
internal fun emojiSide(pixels: Int): Int {
	val wanted = pixels.coerceIn(48, 160)
	for (size in intArrayOf(48, 64, 96, 128, 160)) {
		if (size >= wanted) return size
	}
	return 160
}

/** The gap between two tiles, in dp: the same at every size, so the row still reads as a row. */
internal const val PICKER_TILE_GAP_DP = 4

/** The most tiles a line may hold, and the fewest: six is the grid it ships at, three is the floor. */
internal const val PICKER_MAX_COLUMNS = 6
internal const val PICKER_MIN_COLUMNS = 3

/**
 * How many tiles fit on one line of the grid at this size.
 *
 * A tile is as tall as the slider says and takes an equal share of the width, so the number on a
 * line follows the size: a bigger sticker means fewer, wider tiles rather than the same six columns
 * with the picture still squeezed to a thumb. A line never holds fewer than three.
 */
internal fun pickerColumns(sizeDp: Int, widthDp: Int): Int {
	if (sizeDp <= 0 || widthDp <= 0) return PICKER_MAX_COLUMNS
	val fit = (widthDp - PICKER_TILE_GAP_DP) / (sizeDp + PICKER_TILE_GAP_DP)
	return fit.coerceIn(PICKER_MIN_COLUMNS, PICKER_MAX_COLUMNS)
}

/** Percent-encoding for the name= a link carries; emoji names are already plain, so this rarely bites. */
private fun encodeName(name: String): String {
	val out = StringBuilder(name.length)
	for (character in name) {
		val plain = character.isLetterOrDigit() || character == '_' || character == '-' || character == '.' || character == '~'
		if (plain) out.append(character) else out.append('%').append(String.format("%02X", character.code))
	}
	return out.toString()
}

/** A server the picker can be narrowed to, and the picture the script sent for it. */
internal data class Guild(val id: String, val name: String, val icon: String = "")

/** One entry in the filter row: the server, its picture, and how many tiles it has in this tab. */
internal data class GuildChip(val id: String, val name: String, val count: Int, val icon: String = "")

/** One server's run of tiles in the grid, with the header the All view draws above it. */
internal data class PickerGroup(
	val id: String,
	val name: String,
	val icon: String,
	val count: Int,
	val tiles: List<Expression>,
)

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
	for (guild in guilds) {
		val count = counts[guild.id] ?: 0
		// Only a server with something in this tab: a server with no stickers does not sit in the
		// sticker row claiming nothing.
		if (count <= 0) continue
		out.add(GuildChip(guild.id, guild.name, count, guild.icon))
	}
	// A tile whose server the guild list never mentioned still gets a chip, rather than a grid
	// grouped under a server the filter cannot reach.
	for ((id, count) in counts) {
		if (id.isEmpty() || guilds.any { it.id == id }) continue
		out.add(GuildChip(id, "Server", count))
	}
	return out
}

/**
 * The grid, in runs: one run per server in the All view, one run with no header when a server is
 * picked. A run is only ever a server that has tiles here, and the order follows the guild list.
 */
internal fun pickerGroups(
	all: List<Expression>,
	guilds: List<Guild>,
	guild: String,
	query: String,
): List<PickerGroup> {
	val shown = shownExpressions(all, guild, query)
	if (shown.isEmpty()) return emptyList()
	if (guild.isNotEmpty()) {
		val known = guilds.firstOrNull { it.id == guild }
		return listOf(PickerGroup(guild, known?.name ?: "Server", known?.icon ?: "", shown.size, shown))
	}
	val byGuild = LinkedHashMap<String, MutableList<Expression>>()
	for (tile in shown) {
		byGuild.getOrPut(tile.guild) { ArrayList() }.add(tile)
	}
	val out = ArrayList<PickerGroup>(byGuild.size)
	for (entry in guilds) {
		val tiles = byGuild[entry.id] ?: continue
		out.add(PickerGroup(entry.id, entry.name, entry.icon, tiles.size, tiles))
	}
	for ((id, tiles) in byGuild) {
		if (id.isEmpty()) continue
		if (guilds.any { it.id == id }) continue
		out.add(PickerGroup(id, "Server", "", tiles.size, tiles))
	}
	byGuild[""]?.let { out.add(PickerGroup("", "No server", "", it.size, it)) }
	return out
}

/**
 * A fixed set of workers for picture downloads.
 *
 * A grid of tiles can want two hundred pictures at once, and two hundred connections at once is
 * slower than six and much worse for the phone. The pool keeps the number in flight at [limit], and
 * remembers the highest it ever reached so the harness can prove the limit holds.
 */
internal class BoundedPool(val limit: Int) {
	// Daemon threads: a pool that is idle must never be the reason a process stays up.
	private val workers = java.util.concurrent.Executors.newFixedThreadPool(limit) { task ->
		Thread(task, "pictures").apply { isDaemon = true }
	}
	private val inFlight = java.util.concurrent.atomic.AtomicInteger(0)
	private val peak = java.util.concurrent.atomic.AtomicInteger(0)

	/** How many are running right now. */
	val running: Int get() = inFlight.get()

	/** The most that ever ran at once. */
	val highest: Int get() = peak.get()

	/** How many are waiting for a worker. */
	private val waiting = java.util.concurrent.atomic.AtomicInteger(0)

	val queued: Int get() = waiting.get()

	fun submit(task: () -> Unit) {
		waiting.incrementAndGet()
		workers.execute {
			waiting.decrementAndGet()
			// Counted here, when a worker actually starts: counting at submit would count the queue
			// and the limit would never look held.
			val now = inFlight.incrementAndGet()
			peak.updateAndGet { if (now > it) now else it }
			try {
				task()
			} finally {
				inFlight.decrementAndGet()
			}
		}
	}
}

/**
 * A least-recently-used store with a size budget.
 *
 * Pictures are kept by url, so a scroll back up, a tab switch or a second open draws what is already
 * in hand instead of asking the network again. The budget is what stops a long browse from holding
 * every picture the phone has seen.
 */
internal class LruStore<V>(private val budget: Int, private val weigh: (V) -> Int = { 1 }) {
	private val entries = LinkedHashMap<String, V>(64, 0.75f, true)
	private var held = 0

	val weight: Int get() = synchronized(this) { held }
	val size: Int get() = synchronized(this) { entries.size }

	fun get(key: String): V? = synchronized(this) {
		try {
			entries[key]
		} catch (t: Throwable) {
			null
		}
	}

	fun put(key: String, value: V) {
		synchronized(this) {
			entries.remove(key)?.let { held -= weigh(it) }
			entries[key] = value
			held += weigh(value)
			val iterator = entries.entries.iterator()
			while (held > budget && iterator.hasNext()) {
				val oldest = iterator.next()
				held -= weigh(oldest.value)
				iterator.remove()
			}
		}
	}

	fun clear() {
		synchronized(this) {
			entries.clear()
			held = 0
		}
	}
}
