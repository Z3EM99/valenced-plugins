package com.z3em99.testbubbles

private var failures = 0

private fun check(name: String, ok: Boolean) {
	println((if (ok) "PASS  " else "FAIL  ") + name)
	if (!ok) failures++
}

fun main() {
	val guilds = listOf(Guild("g1", "Alpha"), Guild("g2", "Beta"), Guild("g3", "Empty Server"))
	val tiles = listOf(
		Expression("1", "pepe", "p1", "s1", "g1"),
		Expression("2", "party", "p2", "s2", "g1"),
		Expression("3", "wave", "p3", "s3", "g2"),
		Expression("4", "loose", "p4", "s4", ""),
	)

	check("all servers, no search: every tile", shownExpressions(tiles, "", "").size == 4)
	check("one server narrows to that server", shownExpressions(tiles, "g1", "").map { it.id } == listOf("1", "2"))
	check("another server narrows to its own", shownExpressions(tiles, "g2", "").map { it.id } == listOf("3"))
	check("a server with nothing shows nothing", shownExpressions(tiles, "g3", "").isEmpty())
	check("back to all is everything again", shownExpressions(tiles, "", "").size == 4)
	check("search narrows by name", shownExpressions(tiles, "", "pep").map { it.id } == listOf("1"))
	check("search ignores case", shownExpressions(tiles, "", "PARTY").map { it.id } == listOf("2"))
	check("search inside one server", shownExpressions(tiles, "g1", "wave").isEmpty())
	check("search and server together", shownExpressions(tiles, "g2", "wav").map { it.id } == listOf("3"))
	check("a tile with no server is not in a server view", shownExpressions(tiles, "g1", "loose").isEmpty())

	val chips = guildChips(tiles, guilds)
	check("the row starts with All", chips.first().id == "" && chips.first().name == "All")
	check("All counts every tile that has a server", chips.first().count == 3)
	check("every server is in the row", chips.map { it.id } == listOf("", "g1", "g2", "g3"))
	check("a server with nothing is still there", chips.first { it.id == "g3" }.count == 0)
	check("counts follow the tiles", chips.first { it.id == "g1" }.count == 2)
	check("names come from the guild list", chips.first { it.id == "g3" }.name == "Empty Server")
	check("no chip for a tile with no server", chips.count { it.id.isEmpty() } == 1)

	println(if (failures == 0) "picker logic: all checks passed" else "picker logic: $failures failed")
	if (failures != 0) kotlin.system.exitProcess(1)
}
