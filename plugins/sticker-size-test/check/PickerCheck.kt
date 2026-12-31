/*
 * Checks the picker's sizes on their own, without Android.
 *
 * The two sliders only reach the grid through these two functions, so what is proved here is the
 * arithmetic the panel runs: how many tiles a line holds at a size, and which size an emoji is
 * asked for at. A regression here is a grid that squeezes a big sticker back to a thumb.
 */

package com.z3em99.stickersizetest

private fun check(name: String, ok: Boolean) {
	if (!ok) throw IllegalStateException("failed: $name")
	println("ok: $name")
}

fun main() {
	// The grid it ships at: six columns at the default size, so a slider nobody has touched changes
	// nothing about the picker he already has.
	check("34dp in a 304dp panel is six on a line", pickerColumns(34, 304) == 6)
	check("24dp is still six", pickerColumns(24, 304) == 6)
	check("48dp is five", pickerColumns(48, 304) == 5)
	check("64dp is four", pickerColumns(64, 304) == 4)
	check("64dp in a narrow panel is three, never two", pickerColumns(64, 200) == 3)
	check("a bigger tile never gets more columns", (24..64).all { size ->
		pickerColumns(size, 304) >= pickerColumns(size + 1, 304)
	})
	check("no width or no size answers the six it ships at", pickerColumns(0, 304) == 6 && pickerColumns(34, 0) == 6)

	// The emoji CDN's own sizes, never below the 48 it has always been asked for.
	check("34dp asks for 48", emojiSide(34) == 48)
	check("60dp asks for 64", emojiSide(60) == 64)
	check("100dp asks for 128", emojiSide(100) == 128)
	check("200dp asks for 160 and no more", emojiSide(200) == 160)

	// A sticker is served at its own size whatever is asked, so its url must not change.
	val sticker = Expression(id = "1", name = "cat", guild = "2", sticker = true, extension = "png")
	check(
		"a sticker url does not follow the size",
		sticker.pictureAt(34) == sticker.pictureAt(120) &&
			sticker.pictureAt(120).endsWith("?size=160"),
	)
	val emoji = Expression(id = "3", name = "pepe", guild = "2", sticker = false, animated = false)
	check("an emoji url follows the size", emoji.pictureAt(34).endsWith("?size=48") && emoji.pictureAt(100).endsWith("?size=128"))
	val gif = Expression(id = "4", name = "wiggle", guild = "2", sticker = false, animated = true)
	check("an animated emoji stays a gif", gif.pictureAt(100).endsWith(".gif?size=128"))
	println("all picker checks passed")
}
