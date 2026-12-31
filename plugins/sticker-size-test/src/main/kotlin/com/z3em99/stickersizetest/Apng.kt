/*
 * Part of Floating Bubbles, free software under the GNU General Public License, version 3
 * or later. See the LICENSE file at the repository root.
 *
 * An animated PNG, decoded here rather than by the phone.
 *
 * Discord draws a sticker as an APNG: a PNG whose frames live in fcTL/fdAT chunks. Android cannot
 * play one - Skia's PNG codec reads the first frame and stops, so ImageDecoder only ever animates
 * GIF and WebP - which is why a sticker in the panel is a still picture. This file walks the chunks
 * itself, composites the frames and hands back a strip small enough to hold.
 *
 * Pure Kotlin, no Android in it, so check/ApngCheck.kt runs it on a plain JVM against real stickers.
 */

package com.z3em99.stickersizetest

import java.io.ByteArrayOutputStream
import java.util.zip.Inflater

internal object Apng {

	/** Every frame of one animation, side by side in a single strip. */
	internal class Strip(
		val frameWidth: Int,
		val frameHeight: Int,
		val frameCount: Int,
		/** How long each frame stays, in milliseconds, in frame order. */
		val delays: IntArray,
		/** frameCount frames of frameWidth x frameHeight, ARGB, laid out left to right. */
		val pixels: IntArray,
		/** How many times it plays; 0 is forever. */
		val plays: Int,
	) {
		val stripWidth: Int get() = frameWidth * frameCount
	}

	private val SIGNATURE = byteArrayOf(
		0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
	)

	/** Frames stay on screen between these, however odd the file's timing is. */
	private const val MIN_DELAY_MS = 20
	private const val MAX_DELAY_MS = 2000
	private const val DEFAULT_DELAY_MS = 100

	/** One frame: where it sits, how it is laid down, and its compressed pixels. */
	private class Frame(
		val width: Int,
		val height: Int,
		val x: Int,
		val y: Int,
		val delay: Int,
		val dispose: Int,
		val blend: Int,
		val data: ByteArray,
	)

	/** The chunks of one file, read once. */
	private class Image(
		val width: Int,
		val height: Int,
		val channels: Int,
		val plays: Int,
		val frames: List<Frame>,
	)

	/** True when these bytes are a PNG carrying more than one frame. */
	fun isAnimated(bytes: ByteArray): Boolean {
		if (!hasSignature(bytes)) return false
		var at = 8
		while (at + 12 <= bytes.size) {
			val length = readInt(bytes, at)
			if (length < 0 || at + 12 + length > bytes.size) return false
			when (typeAt(bytes, at + 4)) {
				"acTL" -> return length >= 4 && readInt(bytes, at + 8) > 1
				// A still picture carries its image before any frame chunk, so nothing after it is
				// worth waiting for.
				"IDAT" -> return false
			}
			at += 12 + length
		}
		return false
	}

	/**
	 * The animation, every frame composited and scaled down to fit [maxSide], or null when this file
	 * is not one this decoder reads.
	 *
	 * Nothing here throws: a file it cannot follow is a still picture on the panel, which is where it
	 * started. A sticker is 320 by 320 with eight bit channels and no interlacing; anything else - a
	 * palette, sixteen bits, an interlaced image - falls back rather than being half drawn.
	 */
	fun decode(bytes: ByteArray, maxSide: Int = 160, maxFrames: Int = 60): Strip? = try {
		val image = read(bytes)
		if (image == null || image.frames.size < 2) {
			null
		} else {
			compose(image, maxSide, maxFrames)
		}
	} catch (error: Throwable) {
		null
	}

	// ---- reading the chunks -------------------------------------------------------------------

	private fun read(bytes: ByteArray): Image? {
		if (!hasSignature(bytes)) return null
		var width = 0
		var height = 0
		var channels = 0
		var plays = 0
		var header = false
		val frames = ArrayList<Frame>()
		var meta: IntArray? = null
		var data: ByteArrayOutputStream? = null

		fun flush() {
			val open = meta ?: return
			val bytesOfFrame = data?.toByteArray() ?: ByteArray(0)
			if (bytesOfFrame.isNotEmpty()) {
				frames.add(
					Frame(
						width = open[0],
						height = open[1],
						x = open[2],
						y = open[3],
						delay = open[4],
						dispose = open[5],
						blend = open[6],
						data = bytesOfFrame,
					),
				)
			}
			meta = null
			data = null
		}

		var at = 8
		while (at + 12 <= bytes.size) {
			val length = readInt(bytes, at)
			if (length < 0 || at + 12 + length > bytes.size) return null
			val type = typeAt(bytes, at + 4)
			val start = at + 8
			when (type) {
				"IHDR" -> {
					if (length < 13) return null
					width = readInt(bytes, start)
					height = readInt(bytes, start + 4)
					val depth = bytes[start + 8].toInt() and 0xFF
					val colour = bytes[start + 9].toInt() and 0xFF
					val interlace = bytes[start + 12].toInt() and 0xFF
					if (depth != 8 || interlace != 0) return null
					channels = when (colour) {
						6 -> 4
						2 -> 3
						else -> return null
					}
					if (width <= 0 || height <= 0) return null
					header = true
				}

				"acTL" -> {
					if (length < 8) return null
					plays = readInt(bytes, start + 4)
				}

				"fcTL" -> {
					if (length < 26 || !header) return null
					flush()
					val frameWidth = readInt(bytes, start + 4)
					val frameHeight = readInt(bytes, start + 8)
					val x = readInt(bytes, start + 12)
					val y = readInt(bytes, start + 16)
					if (frameWidth <= 0 || frameHeight <= 0) return null
					if (x < 0 || y < 0 || x + frameWidth > width || y + frameHeight > height) return null
					meta = intArrayOf(
						frameWidth,
						frameHeight,
						x,
						y,
						delayOf(bytes, start + 20, start + 22),
						bytes[start + 24].toInt() and 0xFF,
						bytes[start + 25].toInt() and 0xFF,
					)
					data = ByteArrayOutputStream(16 * 1024)
				}

				// The default image is frame zero when a frame chunk came before it. A file that
				// starts with IDAT is a still picture and is left to the ordinary loader.
				"IDAT" -> {
					val open = data ?: return null
					open.write(bytes, start, length)
				}

				"fdAT" -> {
					if (length < 4) return null
					val open = data ?: return null
					open.write(bytes, start + 4, length - 4)
				}

				"IEND" -> {
					flush()
					break
				}
			}
			at += 12 + length
		}
		flush()
		if (!header || frames.isEmpty()) return null
		return Image(width, height, channels, plays, frames)
	}

	private fun delayOf(bytes: ByteArray, numeratorAt: Int, denominatorAt: Int): Int {
		val numerator = readShort(bytes, numeratorAt)
		val denominator = readShort(bytes, denominatorAt)
		if (numerator <= 0) return DEFAULT_DELAY_MS
		val perSecond = if (denominator == 0) 100 else denominator
		val millis = numerator.toLong() * 1000L / perSecond.toLong()
		return millis.toInt().coerceIn(MIN_DELAY_MS, MAX_DELAY_MS)
	}

	// ---- drawing the frames -------------------------------------------------------------------

	private fun compose(image: Image, maxSide: Int, maxFrames: Int): Strip? {
		val width = image.width
		val height = image.height
		val factor = scaleFactor(width, height, maxSide)
		val frameWidth = (width / factor).coerceAtLeast(1)
		val frameHeight = (height / factor).coerceAtLeast(1)

		// A long animation is thinned rather than cut: the sticker still reads as moving, and the
		// strip stays inside a phone's memory.
		val step = if (image.frames.size > maxFrames) {
			(image.frames.size + maxFrames - 1) / maxFrames
		} else {
			1
		}
		val kept = ArrayList<Int>(maxFrames)
		var index = 0
		while (index < image.frames.size) {
			kept.add(index)
			index += step
		}

		val count = kept.size
		val strip = IntArray(frameWidth * frameHeight * count)
		val delays = IntArray(count)
		val canvas = IntArray(width * height)
		var previous = IntArray(0)

		for ((order, frameIndex) in kept.withIndex()) {
			val frame = image.frames[frameIndex]
			val pixels = framePixels(frame, image.channels) ?: return null
			val keep = frame.dispose == 2
			if (keep) {
				previous = IntArray(frame.width * frame.height)
				for (y in 0 until frame.height) {
					System.arraycopy(
						canvas,
						(frame.y + y) * width + frame.x,
						previous,
						y * frame.width,
						frame.width,
					)
				}
			}
			for (y in 0 until frame.height) {
				val target = (frame.y + y) * width + frame.x
				val source = y * frame.width
				if (frame.blend == 0) {
					System.arraycopy(pixels, source, canvas, target, frame.width)
				} else {
					for (x in 0 until frame.width) {
						canvas[target + x] = over(pixels[source + x], canvas[target + x])
					}
				}
			}

			downscale(canvas, width, height, factor, strip, order * frameWidth * frameHeight, frameWidth, frameHeight)
			delays[order] = frame.delay

			when (frame.dispose) {
				1 -> for (y in 0 until frame.height) {
					java.util.Arrays.fill(
						canvas,
						(frame.y + y) * width + frame.x,
						(frame.y + y) * width + frame.x + frame.width,
						0,
					)
				}

				2 -> if (previous.isNotEmpty()) {
					for (y in 0 until frame.height) {
						System.arraycopy(
							previous,
							y * frame.width,
							canvas,
							(frame.y + y) * width + frame.x,
							frame.width,
						)
					}
				}
			}
		}
		return Strip(frameWidth, frameHeight, count, delays, strip, image.plays)
	}

	/** A frame's compressed pixels as ARGB, or null when the deflate stream does not read. */
	private fun framePixels(frame: Frame, channels: Int): IntArray? {
		val stride = frame.width * channels
		val expected = frame.height * (stride + 1)
		val raw = ByteArray(expected)
		val inflater = Inflater()
		try {
			inflater.setInput(frame.data)
			var filled = 0
			while (filled < expected && !inflater.finished()) {
				val read = inflater.inflate(raw, filled, expected - filled)
				if (read == 0) {
					if (inflater.needsInput() || inflater.needsDictionary()) break
				}
				filled += read
			}
			if (filled < expected) return null
		} catch (error: Throwable) {
			return null
		} finally {
			inflater.end()
		}

		unfilter(raw, frame.width, frame.height, channels)
		val out = IntArray(frame.width * frame.height)
		var at = 0
		for (y in 0 until frame.height) {
			var line = y * (stride + 1) + 1
			for (x in 0 until frame.width) {
				out[at++] = if (channels == 4) {
					val r = raw[line].toInt() and 0xFF
					val g = raw[line + 1].toInt() and 0xFF
					val b = raw[line + 2].toInt() and 0xFF
					val a = raw[line + 3].toInt() and 0xFF
					(a shl 24) or (r shl 16) or (g shl 8) or b
				} else {
					val r = raw[line].toInt() and 0xFF
					val g = raw[line + 1].toInt() and 0xFF
					val b = raw[line + 2].toInt() and 0xFF
					(0xFF shl 24) or (r shl 16) or (g shl 8) or b
				}
				line += channels
			}
		}
		return out
	}

	/** PNG's five row filters, undone in place. */
	private fun unfilter(raw: ByteArray, width: Int, height: Int, channels: Int) {
		val stride = width * channels
		for (y in 0 until height) {
			val row = y * (stride + 1)
			val filter = raw[row].toInt() and 0xFF
			val line = row + 1
			val above = line - (stride + 1)
			when (filter) {
				0 -> Unit
				1 -> for (i in channels until stride) {
					raw[line + i] = (raw[line + i] + raw[line + i - channels]).toByte()
				}

				2 -> if (y > 0) for (i in 0 until stride) {
					raw[line + i] = (raw[line + i] + raw[above + i]).toByte()
				}

				3 -> for (i in 0 until stride) {
					val left = if (i >= channels) raw[line + i - channels].toInt() and 0xFF else 0
					val up = if (y > 0) raw[above + i].toInt() and 0xFF else 0
					raw[line + i] = (raw[line + i] + ((left + up) shr 1)).toByte()
				}

				4 -> for (i in 0 until stride) {
					val left = if (i >= channels) raw[line + i - channels].toInt() and 0xFF else 0
					val up = if (y > 0) raw[above + i].toInt() and 0xFF else 0
					val corner = if (y > 0 && i >= channels) raw[above + i - channels].toInt() and 0xFF else 0
					raw[line + i] = (raw[line + i] + paeth(left, up, corner)).toByte()
				}
			}
		}
	}

	private fun paeth(left: Int, up: Int, corner: Int): Int {
		val estimate = left + up - corner
		val toLeft = Math.abs(estimate - left)
		val toUp = Math.abs(estimate - up)
		val toCorner = Math.abs(estimate - corner)
		return when {
			toLeft <= toUp && toLeft <= toCorner -> left
			toUp <= toCorner -> up
			else -> corner
		}
	}

	/** One pixel laid over another, both ARGB. */
	private fun over(source: Int, under: Int): Int {
		val sa = (source ushr 24) and 0xFF
		if (sa == 0xFF) return source
		if (sa == 0) return under
		val ua = (under ushr 24) and 0xFF
		val outA = sa + ua * (255 - sa) / 255
		if (outA == 0) return 0
		fun channel(shift: Int): Int {
			val s = (source ushr shift) and 0xFF
			val u = (under ushr shift) and 0xFF
			return (s * sa * 255 + u * ua * (255 - sa)) / (outA * 255)
		}
		return (outA shl 24) or (channel(16) shl 16) or (channel(8) shl 8) or channel(0)
	}

	/** The whole canvas, shrunk by [factor] into the strip, averaging each block. */
	private fun downscale(
		canvas: IntArray,
		width: Int,
		height: Int,
		factor: Int,
		out: IntArray,
		outAt: Int,
		outWidth: Int,
		outHeight: Int,
	) {
		if (factor == 1) {
			System.arraycopy(canvas, 0, out, outAt, outWidth * outHeight)
			return
		}
		val block = factor * factor
		for (y in 0 until outHeight) {
			for (x in 0 until outWidth) {
				var a = 0
				var r = 0
				var g = 0
				var b = 0
				for (dy in 0 until factor) {
					val row = (y * factor + dy) * width + x * factor
					for (dx in 0 until factor) {
						val pixel = canvas[row + dx]
						val alpha = (pixel ushr 24) and 0xFF
						a += alpha
						r += ((pixel ushr 16) and 0xFF) * alpha
						g += ((pixel ushr 8) and 0xFF) * alpha
						b += (pixel and 0xFF) * alpha
					}
				}
				val alpha = a / block
				val pixel = if (a == 0) {
					0
				} else {
					(alpha shl 24) or ((r / a) shl 16) or ((g / a) shl 8) or (b / a)
				}
				out[outAt + y * outWidth + x] = pixel
			}
		}
	}

	private fun scaleFactor(width: Int, height: Int, maxSide: Int): Int {
		val longest = maxOf(width, height)
		if (longest <= maxSide) return 1
		return (longest + maxSide - 1) / maxSide
	}

	// ---- the file's own bytes -----------------------------------------------------------------

	private fun hasSignature(bytes: ByteArray): Boolean {
		if (bytes.size < 8) return false
		for (index in SIGNATURE.indices) if (bytes[index] != SIGNATURE[index]) return false
		return true
	}

	private fun typeAt(bytes: ByteArray, at: Int): String =
		String(bytes, at, 4, Charsets.ISO_8859_1)

	private fun readInt(bytes: ByteArray, at: Int): Int {
		if (at < 0 || at + 4 > bytes.size) return -1
		return ((bytes[at].toInt() and 0xFF) shl 24) or
			((bytes[at + 1].toInt() and 0xFF) shl 16) or
			((bytes[at + 2].toInt() and 0xFF) shl 8) or
			(bytes[at + 3].toInt() and 0xFF)
	}

	private fun readShort(bytes: ByteArray, at: Int): Int {
		if (at < 0 || at + 2 > bytes.size) return 0
		return ((bytes[at].toInt() and 0xFF) shl 8) or (bytes[at + 1].toInt() and 0xFF)
	}
}
