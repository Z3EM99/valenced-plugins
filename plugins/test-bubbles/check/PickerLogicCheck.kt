package com.z3em99.testbubbles

private var failures = 0

private fun check(name: String, ok: Boolean) {
	println((if (ok) "PASS  " else "FAIL  ") + name)
	if (!ok) failures++
}

fun main() {
	// Two servers with emoji, one with a sticker only, one with neither, and an icon on one.
	val guilds = listOf(
		Guild("g1", "Alpha", "https://cdn.discordapp.com/icons/g1/abc.png?size=64"),
		Guild("g2", "Beta", ""),
		Guild("g3", "Sticker Only", ""),
		Guild("g4", "Empty Server", ""),
	)
	val emojis = listOf(
		Expression("1", "pepe", "g1"),
		Expression("2", "party", "g1"),
		Expression("3", "wave", "g2"),
		Expression("4", "loose", ""),
	)
	val stickers = listOf(
		Expression("10", "cat", "g3", sticker = true),
		Expression("11", "dog", "g1", sticker = true),
	)

	// a tile makes its own urls and its own send text, when it is drawn or tapped
	check("an emoji draws from its png", Expression("123", "pepe", "g1").picture == "https://cdn.discordapp.com/emojis/123.png?size=48")
	check(
		"an emoji sends the Fake Nitro link",
		Expression("123", "pepe", "g1").sendText() ==
			"[pepe](https://cdn.discordapp.com/emojis/123.webp?size=48&name=pepe)",
	)
	check(
		"an animated emoji draws from its gif",
		Expression("456", "catjam", "g1", animated = true).picture ==
			"https://cdn.discordapp.com/emojis/456.gif?size=48",
	)
	check(
		"a sticker draws at 160",
		Expression("789", "cat", "g3", sticker = true).picture ==
			"https://cdn.discordapp.com/stickers/789.png?size=160",
	)
	check(
		"a sticker sends a link",
		Expression("789", "cat", "g3", sticker = true).sendText() ==
			"https://media.discordapp.net/stickers/789.png?size=160",
	)
	check(
		"a gif sticker sends a gif",
		Expression("790", "party", "g1", sticker = true, extension = "gif").sendText() ==
			"https://media.discordapp.net/stickers/790.gif?size=160",
	)
	check("a name is escaped in the link", Expression("1", "a b").sendText().contains("name=a%20b"))

	// what the grid shows for a server and a search
	check("all servers, no search: every tile", shownExpressions(emojis, "", "").size == 4)
	check("one server narrows to that server", shownExpressions(emojis, "g1", "").map { it.id } == listOf("1", "2"))
	check("a server with nothing shows nothing", shownExpressions(emojis, "g4", "").isEmpty())
	check("search narrows by name", shownExpressions(emojis, "", "pep").map { it.id } == listOf("1"))
	check("search ignores case", shownExpressions(emojis, "", "PARTY").map { it.id } == listOf("2"))
	check("search and server together", shownExpressions(emojis, "g1", "wav").isEmpty())

	// the chip row: All, then only the servers with something in this tab
	val emojiChips = guildChips(emojis, guilds)
	val stickerChips = guildChips(stickers, guilds)
	check("the row starts with All", emojiChips.first().id == "" && emojiChips.first().name == "All")
	check("All counts the emoji", emojiChips.first().count == 3)
	check("All counts the stickers", stickerChips.first().count == 2)
	check(
		"the emoji row is the servers with emoji",
		emojiChips.map { it.id } == listOf("", "g1", "g2"),
	)
	check(
		"the sticker row is the servers with stickers",
		stickerChips.map { it.id } == listOf("", "g1", "g3"),
	)
	check("the two rows differ", emojiChips.map { it.id } != stickerChips.map { it.id })
	check("a server with no stickers is not in the sticker row", stickerChips.none { it.id == "g2" })
	check("a server with nothing is in neither row", emojiChips.none { it.id == "g4" } && stickerChips.none { it.id == "g4" })
	check("a chip carries the server's picture", emojiChips.first { it.id == "g1" }.icon.endsWith("abc.png?size=64"))
	check("a server with no picture carries none", emojiChips.first { it.id == "g2" }.icon.isEmpty())
	check("counts follow the tiles", emojiChips.first { it.id == "g1" }.count == 2)

	// the grid: grouped by server in All, one run when a server is picked
	val groups = pickerGroups(emojis, guilds, "", "")
	check("All is grouped by server", groups.map { it.id } == listOf("g1", "g2", ""))
	check("a group holds its own tiles", groups.first { it.id == "g1" }.tiles.map { it.id } == listOf("1", "2"))
	check("a group counts its own tiles", groups.first { it.id == "g1" }.count == 2)
	check("a group carries the server's name", groups.first { it.id == "g1" }.name == "Alpha")
	check("a group carries the server's picture", groups.first { it.id == "g1" }.icon.contains("abc.png"))
	check("a tile with no server is its own run", groups.last().id == "" && groups.last().tiles.map { it.id } == listOf("4"))
	check("a server with nothing gets no run", groups.none { it.id == "g4" })
	check("the runs cover every tile", groups.sumOf { it.tiles.size } == 4)

	val one = pickerGroups(emojis, guilds, "g1", "")
	check("a picked server is one run", one.size == 1 && one.first().id == "g1")
	check("a picked server keeps its tiles", one.first().tiles.map { it.id } == listOf("1", "2"))
	check("search narrows inside the runs", pickerGroups(emojis, guilds, "", "pep").map { it.id } == listOf("g1"))
	check("search can empty the grid", pickerGroups(emojis, guilds, "", "zzz").isEmpty())
	check("a picked server with a search keeps only matches", pickerGroups(emojis, guilds, "g1", "pep").first().tiles.map { it.id } == listOf("1"))

	// ---- the picture loader: a bounded pool, and a store that answers a second pass
	val pool = BoundedPool(6)
	val done = java.util.concurrent.atomic.AtomicInteger(0)
	for (i in 0 until 60) {
		pool.submit {
			Thread.sleep(5)
			done.incrementAndGet()
		}
	}
	val until = System.currentTimeMillis() + 5000
	while (done.get() < 60 && System.currentTimeMillis() < until) Thread.sleep(5)
	check("every queued download ran", done.get() == 60)
	check("the pool never went past its limit", pool.highest <= 6)
	check("the pool did use its limit", pool.highest >= 2)

	val store = LruStore<String>(budget = 10_000) { it.length }
	var downloads = 0
	fun picture(url: String): String {
		store.get(url)?.let { return it }
		downloads += 1
		val value = "picture:$url"
		store.put(url, value)
		return value
	}
	val urls = (1..40).map { "https://cdn.example/$it.png" }
	for (url in urls) picture(url)
	val firstPass = downloads
	for (url in urls) picture(url)
	check("the first pass downloaded each picture once", firstPass == 40)
	check("a second pass downloads nothing", downloads == firstPass)
	check("the store kept every picture", store.size == 40)

	val small = LruStore<String>(budget = 10) { it.length }
	for (i in 1..40) small.put("key$i", "0123456789")
	check("the store evicts past its budget", small.weight <= 10 && small.size < 40)
	check("the store keeps the newest and drops the oldest", small.get("key40") != null && small.get("key1") == null)

	println(if (failures == 0) "picker logic: all checks passed" else "picker logic: $failures failed")
	kotlin.system.exitProcess(if (failures == 0) 0 else 1)
}
