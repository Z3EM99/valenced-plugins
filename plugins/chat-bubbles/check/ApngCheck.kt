/*
 * Part of Floating Bubbles, free software under the GNU General Public License, version 3
 * or later. See the LICENSE file at the repository root.
 *
 * Runs Apng.kt on a plain JVM against real sticker files, so the decoder is proven before it ever
 * reaches a phone.
 *
 *   kotlinc Apng.kt ApngCheck.kt -include-runtime -d apng-check.jar
 *   java -jar apng-check.jar <sticker.png>... [--out DIR]
 *
 * For each file it prints the frames, their size and their timing, and writes the frames it kept as
 * PPM images so they can be looked at.
 */

package com.z3em99.stickertest

import java.io.File

fun main(arguments: Array<String>) {
	var out = ""
	val files = ArrayList<String>()
	var index = 0
	while (index < arguments.size) {
		if (arguments[index] == "--out" && index + 1 < arguments.size) {
			out = arguments[index + 1]
			index += 2
			continue
		}
		files.add(arguments[index])
		index += 1
	}
	if (files.isEmpty()) {
		println("no files given")
		return
	}
	if (out.isNotEmpty()) File(out).mkdirs()

	for (path in files) {
		val bytes = File(path).readBytes()
		val name = File(path).nameWithoutExtension
		println("== $name (${bytes.size} bytes) animated=${Apng.isAnimated(bytes)}")
		val started = System.currentTimeMillis()
		val strip = Apng.decode(bytes, maxSide = 160, maxFrames = 60)
		val took = System.currentTimeMillis() - started
		if (strip == null) {
			println("   not decoded")
			continue
		}
		val total = strip.delays.sum()
		println(
			"   frames ${strip.frameCount} at ${strip.frameWidth}x${strip.frameHeight}, " +
				"delays ${strip.delays.toList()}, plays ${strip.plays}, " +
				"loop ${total}ms, decoded in ${took}ms",
		)
		if (out.isEmpty()) continue
		File(out, "$name.txt").writeText(
			"${strip.frameWidth}x${strip.frameHeight} ${strip.frameCount} ${strip.delays.joinToString(",")}",
		)
		for (frame in 0 until strip.frameCount) {
			writeFrame(File(out, "$name-$frame.argb"), strip, frame)
		}
	}
}

/** One frame of the strip as raw ARGB words, which any image tool can be pointed at. */
private fun writeFrame(file: File, strip: Apng.Strip, frame: Int) {
	val body = java.nio.ByteBuffer.allocate(strip.frameWidth * strip.frameHeight * 4)
		.order(java.nio.ByteOrder.BIG_ENDIAN)
	val base = frame * strip.frameWidth * strip.frameHeight
	for (pixelIndex in 0 until strip.frameWidth * strip.frameHeight) {
		body.putInt(strip.pixels[base + pixelIndex])
	}
	file.writeBytes(body.array())
}
