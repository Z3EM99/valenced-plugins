/*
 * Part of Floating Bubbles, free software under the GNU General Public License, version 3
 * or later. See the LICENSE file at the repository root.
 *
 * A sticker that moves.
 *
 * A sticker is an APNG, and the phone cannot play one (see Apng.kt), so the frames are decoded here
 * and drawn from a single strip: one bitmap holds every frame side by side, and the drawable picks
 * the one the clock says is showing. A row rebuilt by the next push carries on from where the
 * animation had got to, because the frame is read from the clock and not from a counter.
 *
 * Everything heavy happens on a worker thread, once per url, and the result is kept in a small LRU
 * store. Nothing in this file throws into the panel: a sticker that cannot be decoded is the still
 * picture the panel drew before.
 */

package com.z3em99.stickersizetest

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.Drawable
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.ImageDecoder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.nio.ByteBuffer

/** The decoded frames of one sticker: the strip, its timing, and when the animation began. */
internal class Frames(
	val strip: Bitmap,
	val frameWidth: Int,
	val frameHeight: Int,
	val frameCount: Int,
	val delays: IntArray,
	/** The uptime the animation started at, so a rebuilt row shows the frame the clock is on. */
	val origin: Long,
) {
	val byteCount: Int get() = strip.byteCount
	val total: Int = delays.sum().coerceAtLeast(1)
}

/**
 * One view's view of those frames.
 *
 * A drawable belongs to a view, so each row gets its own; they all read the same strip and the same
 * clock, which is what keeps a rebuild from starting the sticker again from its first frame.
 */
internal class Motion(
	private val frames: Frames,
	private val label: String = "",
	private val tile: Boolean = false,
) : Drawable(), Stoppable {
	private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
	private val handler = Handler(Looper.getMainLooper())
	private val source = Rect()
	private val target = Rect()
	private var ticking = false
	private var alpha = 255
	private var filter: ColorFilter? = null

	private val tick = object : Runnable {
		override fun run() {
			if (!ticking) return
			invalidateSelf()
			handler.postDelayed(this, TICK_MS)
		}
	}

	override fun draw(canvas: Canvas) {
		if (frames.frameCount <= 0) return
		val frame = frameAt(SystemClock.uptimeMillis())
		source.set(frame * frames.frameWidth, 0, (frame + 1) * frames.frameWidth, frames.frameHeight)
		target.set(bounds)
		paint.alpha = alpha
		paint.colorFilter = filter
		canvas.drawBitmap(frames.strip, source, target, paint)
	}

	/** The frame the clock is on, looping for as long as the panel is open. */
	private fun frameAt(now: Long): Int {
		var elapsed = ((now - frames.origin) % frames.total).toInt()
		if (elapsed < 0) elapsed = 0
		for (index in frames.delays.indices) {
			if (elapsed < frames.delays[index]) return index
			elapsed -= frames.delays[index]
		}
		return frames.frameCount - 1
	}

	override fun setVisible(visible: Boolean, restart: Boolean): Boolean {
		val changed = super.setVisible(visible, restart)
		if (visible) start() else stop()
		return changed
	}

	private fun start() {
		if (ticking || frames.frameCount < 2) return
		if (!Motions.reserve(tile)) {
			Motions.tell("cap:$label", "animation waiting: $label (already ${Motions.moving} moving)")
			Motions.wait(this)
			return
		}
		Motions.tell("play:$label", "animation started: $label, ${frames.frameCount} frames")
		ticking = true
		Motions.watch(this)
		handler.postDelayed(tick, TICK_MS)
	}

	private fun stop() {
		Motions.unwait(this)
		if (!ticking) return
		ticking = false
		handler.removeCallbacks(tick)
		Motions.forget(this)
		Motions.release(tile)
	}

	override fun halt() = stop()

	override fun retry(): Boolean {
		if (ticking) return true
		start()
		return ticking
	}

	override fun setAlpha(alpha: Int) {
		this.alpha = alpha
	}

	override fun setColorFilter(colorFilter: ColorFilter?) {
		this.filter = colorFilter
	}

	@Deprecated("Deprecated in Drawable", ReplaceWith("PixelFormat.TRANSLUCENT"))
	override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

	// The frames are decoded at half the size they are drawn at, so the strip stays small; reporting
	// the size it is drawn at keeps a moving sticker the same size as a still one beside it.
	override fun getIntrinsicWidth(): Int = frames.frameWidth * DRAWN_SCALE

	override fun getIntrinsicHeight(): Int = frames.frameHeight * DRAWN_SCALE

	private companion object {
		/** 40ms a look: a frame of a sticker lasts 78ms or more, so nothing is stepped over. */
		const val TICK_MS = 40L

		/** The strip is decoded at half size; a sticker is drawn at up to 120dp. */
		const val DRAWN_SCALE = 2
	}
}

/**
 * A GIF the framework plays itself.
 *
 * A sticker is an APNG and is drawn by [Motion]; a custom emoji and a posted GIF are GIFs, and
 * Android has played those since API 28 - so the frames are left to the platform and this wrapper
 * only starts it when the row is on screen and stops it when it is not.
 */
internal class Framed(
	private val inner: Drawable,
	private val label: String = "",
	private val tile: Boolean = false,
) : Drawable(), Stoppable, Attachable {
	private var ticking = false

	/**
	 * The animated drawable repaints itself through its own callback, and nothing hands it one: an
	 * ImageSpan only draws it. Without this the frames ran and the row kept the first one painted.
	 */
	override fun attach(callback: Drawable.Callback?) {
		this.callback = callback
		try {
			inner.callback = callback
		} catch (error: Throwable) {
			// A drawable that refuses a callback still draws; it just will not repaint on its own.
		}
	}

	override fun draw(canvas: Canvas) {
		inner.setBounds(bounds)
		inner.alpha = alpha
		inner.colorFilter = colorFilter
		inner.draw(canvas)
	}

	override fun setVisible(visible: Boolean, restart: Boolean): Boolean {
		val changed = super.setVisible(visible, restart)
		if (visible) start() else stop()
		return changed
	}

	private fun start() {
		if (ticking) return
		val animated = inner as? AnimatedImageDrawable ?: return
		if (!Motions.reserve(tile)) {
			Motions.tell("cap:$label", "gif waiting: $label (already ${Motions.moving} moving)")
			Motions.wait(this)
			return
		}
		ticking = true
		Motions.watch(this)
		try {
			animated.start()
			Motions.tell("play:$label", "gif started: $label")
		} catch (error: Throwable) {
			Motions.tell("bad:$label", "gif did not start: $label (${error.javaClass.simpleName})")
			ticking = false
			Motions.forget(this)
			Motions.release(tile)
		}
	}

	private fun stop() {
		Motions.unwait(this)
		if (!ticking) return
		ticking = false
		try {
			(inner as? AnimatedImageDrawable)?.stop()
		} catch (error: Throwable) {
			// A stopped animation that will not stop is not worth a crash in the panel.
		}
		Motions.forget(this)
		Motions.release(tile)
	}

	override fun halt() = stop()

	override fun retry(): Boolean {
		if (ticking) return true
		start()
		return ticking
	}

	override fun setAlpha(alpha: Int) {
		this.alpha = alpha
	}

	override fun setColorFilter(colorFilter: ColorFilter?) {
		this.filter = colorFilter
	}

	private var alpha = 255
	private var filter: ColorFilter? = null

	@Deprecated("Deprecated in Drawable", ReplaceWith("PixelFormat.TRANSLUCENT"))
	override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

	override fun getIntrinsicWidth(): Int = inner.intrinsicWidth

	override fun getIntrinsicHeight(): Int = inner.intrinsicHeight
}

/**
 * An animated drawable at the size a line of text wants it.
 *
 * An ImageSpan sizes what it draws from the drawable's intrinsic size, so an emoji's GIF would come
 * out at its own 48 pixels instead of the size the panel draws emoji at. This reports that size and
 * lets the picture fill it.
 */
internal class Sized(private val inner: Drawable, private val size: Int) : Drawable(), Attachable {
	/** The callback has to reach the animation inside, or no frame ever reaches the text. */
	override fun attach(callback: Drawable.Callback?) {
		this.callback = callback
		(inner as? Attachable)?.attach(callback)
		try {
			inner.callback = callback
		} catch (error: Throwable) {
			// As above: drawing still works, repainting may not.
		}
	}

	override fun draw(canvas: Canvas) {
		inner.setBounds(bounds)
		inner.alpha = alpha
		inner.colorFilter = colorFilter
		inner.draw(canvas)
	}

	override fun setVisible(visible: Boolean, restart: Boolean): Boolean {
		inner.setVisible(visible, restart)
		return super.setVisible(visible, restart)
	}

	override fun setAlpha(alpha: Int) {
		this.alpha = alpha
	}

	override fun setColorFilter(colorFilter: ColorFilter?) {
		this.filter = colorFilter
	}

	private var alpha = 255
	private var filter: ColorFilter? = null

	@Deprecated("Deprecated in Drawable", ReplaceWith("PixelFormat.TRANSLUCENT"))
	override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

	override fun getIntrinsicWidth(): Int = size

	override fun getIntrinsicHeight(): Int = size
}

/**
 * The GIF decoder, kept in its own class so a phone older than API 28 never loads it.
 */
internal object Gif {
	fun drawable(bytes: ByteArray, label: String = "", tile: Boolean = false): Drawable? {
		if (Build.VERSION.SDK_INT < 28) return null
		return try {
			val decoded = ImageDecoder.decodeDrawable(ImageDecoder.createSource(ByteBuffer.wrap(bytes)))
			// What the decoder actually returned is the answer, not the file's name: a webp that
			// holds one frame comes back as a BitmapDrawable, and handing that on as an animation
			// made a still picture take an animation slot. Only a real AnimatedImageDrawable is one;
			// anything else is left to the still-picture path.
			if (decoded is AnimatedImageDrawable) {
				decoded.repeatCount = AnimatedImageDrawable.REPEAT_INFINITE
				Framed(decoded, label, tile)
			} else {
				null
			}
		} catch (error: Throwable) {
			null
		}
	}

}

/** A wrapper that has to hand a drawable callback down to the animation it holds. */
internal interface Attachable {
	fun attach(callback: Drawable.Callback?)
}

/** Something that can be told to stop, and asked to try again when a slot comes free. */
internal interface Stoppable {
	fun halt()

	/** Try to start again; true when it did. */
	fun retry(): Boolean
}

/** The decoded stickers, and the work that decodes them. */
internal object Motions {
	/** A sticker animation is a few megabytes of bitmap; two or three of them are worth keeping. */
	private const val BUDGET_BYTES = 16 * 1024 * 1024
	private const val MAX_SIDE = 160
	private const val MAX_FRAMES = 60
	/**
	 * A picker tile is drawn at about 44dp, so its frames are decoded at 80 pixels and at most 32 of
	 * them: a 160-pixel strip with sixty frames was four times the bitmap and the decode work for a
	 * picture the size of a thumb, on tiles that mostly scroll past.
	 */
	private const val TILE_SIDE = 80
	private const val TILE_FRAMES = 32

	/**
	 * How many pictures may move at once. Every animated emoji in a chat asks, and eight was spent
	 * before the message he was reading got a turn; the picker's tiles never ask at all.
	 */
	private const val MAX_PLAYING = 24
	/**
	 * The picker's tiles get their own room: a grid must never starve the messages. It is as big as
	 * the grid asks for, so every tile on screen moves and only the ones scrolled out of sight wait.
	 */
	private val tileLimit = java.util.concurrent.atomic.AtomicInteger(12)

	private val cache = LruStore<Frames>(BUDGET_BYTES) { it.byteCount }
	// A GIF is small and the framework wants the whole file again for each view, so the bytes are
	// kept and a drawable is built from them when a row asks.
	private val gifs = LruStore<ByteArray>(4 * 1024 * 1024) { it.size }
	private val loading = java.util.Collections.synchronizedSet(HashSet<String>())
	private val pool = BoundedPool(3)
	private val main = Handler(Looper.getMainLooper())
	private val playing = java.util.concurrent.atomic.AtomicInteger(0)
	private val tilesPlaying = java.util.concurrent.atomic.AtomicInteger(0)
	// Every drawable that is moving right now. A rebuilt panel throws its rows away, and a row that
	// was moving would otherwise keep its handler ticking with nothing on screen.
	private val live: MutableSet<Stoppable> = java.util.Collections.synchronizedSet(
		java.util.Collections.newSetFromMap(java.util.WeakHashMap<Stoppable, Boolean>()),
	)

	internal fun watch(moving: Stoppable) {
		live.add(moving)
	}

	internal fun forget(moving: Stoppable) {
		live.remove(moving)
	}

	/** Stops every moving drawable, called before the panel builds its rows again. */
	fun haltAll() {
		val copy = synchronized(live) { live.toList() }
		for (moving in copy) {
			try {
				moving.halt()
			} catch (error: Throwable) {
				// A drawable that will not stop is not worth a crash in the panel.
			}
		}
	}
	private val failed = java.util.concurrent.ConcurrentHashMap<String, Long>()

	/**
	 * Whether these bytes may carry an animation the framework can play: a GIF, or a WebP (which is
	 * a RIFF file). Read here so [Gif] is never loaded on a phone that cannot use it.
	 */
	private fun isGif(bytes: ByteArray): Boolean {
		if (bytes.size < 12) return false
		val gif = bytes[0] == 'G'.code.toByte() && bytes[1] == 'I'.code.toByte() &&
			bytes[2] == 'F'.code.toByte() && bytes[3] == '8'.code.toByte()
		val riff = bytes[0] == 'R'.code.toByte() && bytes[1] == 'I'.code.toByte() &&
			bytes[2] == 'F'.code.toByte() && bytes[3] == 'F'.code.toByte() &&
			bytes[8] == 'W'.code.toByte() && bytes[9] == 'E'.code.toByte() &&
			bytes[10] == 'B'.code.toByte() && bytes[11] == 'P'.code.toByte()
		return gif || riff
	}

	/**
	 * A new drawable over what is already in hand - the APNG's frames, or the GIF itself - or null
	 * when this url has not been decoded yet.
	 */
	fun cached(url: String, tile: Boolean = false, side: Int = TILE_SIDE): Drawable? {
		cache.get(key(url, tile, side))?.let { return Motion(it, short(url), tile) }
		gifs.get(url)?.let { return Gif.drawable(it, short(url), tile) }
		return null
	}

	/** How many stickers are moving right now, for the log. */
	val moving: Int get() = playing.get()

	// One line per url: an emoji that stays still has to say in the log which step it stopped at,
	// instead of leaving the next build to guess.
	private val told = java.util.Collections.synchronizedSet(HashSet<String>())

	/** How many animations have been decoded since the last cost line. */
	private val decoded = java.util.concurrent.atomic.AtomicInteger(0)

	internal fun tookDecodes(): Int = decoded.getAndSet(0)

	/** How many picker tiles are moving, for the log. */
	val tilesMoving: Int get() = tilesPlaying.get()

	internal fun tell(key: String, line: String) {
		if (!told.add(key)) return
		try {
			Overlay.note(line)
		} catch (error: Throwable) {
			// A log line is never worth a throw inside the panel.
		}
	}

	/**
	 * What a decoded picture is kept under.
	 *
	 * A picker tile is decoded at the size the slider gives it, so one url can be held at more than
	 * one size; a message's picture is always decoded at the same size, and keeps the url alone.
	 */
	private fun key(url: String, tile: Boolean, side: Int): String =
		if (tile) "$url#$side" else url

	/** The last part of a url, which is the only part a log needs: emojis/123.gif?size=48. */
	internal fun short(url: String): String = url.substringAfterLast('/').take(48)

	// Animations that asked while the room was full. They are kept, not dropped, and the next free
	// slot is handed to one of them.
	private val queued: MutableList<Stoppable> = java.util.Collections.synchronizedList(ArrayList())

	internal fun reserve(tile: Boolean = false): Boolean {
		val counter = if (tile) tilesPlaying else playing
		val limit = if (tile) tileLimit.get() else MAX_PLAYING
		while (true) {
			val now = counter.get()
			if (now >= limit) return false
			if (counter.compareAndSet(now, now + 1)) return true
		}
	}

	internal fun release(tile: Boolean = false) {
		val counter = if (tile) tilesPlaying else playing
		while (true) {
			val now = counter.get()
			if (now <= 0) return
			if (counter.compareAndSet(now, now - 1)) break
		}
		wakeOne()
	}

	/** Gives the next waiting animation a turn, if there is one. */
	private fun wakeOne() {
		val next = synchronized(queued) {
			if (queued.isEmpty()) null else queued.removeAt(0)
		} ?: return
		try {
			if (!next.retry()) queued.add(next)
		} catch (error: Throwable) {
			// A waiting animation that will not start is dropped rather than retried forever.
		}
	}

	/** Says how many tiles are on screen, so the grid can move all of them. */
	internal fun tileRoom(count: Int) {
		tileLimit.set(count.coerceIn(1, 64))
	}

	/** Takes an animation out of the line: a tile scrolled away must not start behind his back. */
	internal fun unwait(moving: Stoppable) {
		synchronized(queued) { queued.remove(moving) }
	}

	/** Puts an animation in line for the next free slot. */
	internal fun wait(moving: Stoppable) {
		synchronized(queued) {
			if (!queued.contains(moving)) queued.add(moving)
		}
	}

	/**
	 * The picture for this url, decoded once.
	 *
	 * [ready] is handed a [Motion] when the file is an animation, and a plain [Bitmap] when it is not;
	 * either way the caller draws something. A url that just failed is left alone for a minute, the
	 * same as the still pictures.
	 */
	fun load(
		url: String,
		ready: (Drawable?, Bitmap?) -> Unit,
		failedNow: (() -> Unit)? = null,
		tile: Boolean = false,
		side: Int = TILE_SIDE,
	) {
		val cacheKey = key(url, tile, side)
		cached(url, tile, side)?.let {
			ready(it, null)
			return
		}
		val failedAt = failed[cacheKey]
		if (failedAt != null && System.currentTimeMillis() - failedAt < 60_000L) {
			failedNow?.invoke()
			return
		}
		if (!loading.add(cacheKey)) return
		pool.submit {
			val bytes = Pictures.bytes(url)
			loading.remove(cacheKey)
			if (bytes == null) {
				tell("bytes:$url", "picture ${short(url)}: download failed")
				failed[cacheKey] = System.currentTimeMillis()
				main.post { failedNow?.invoke() }
				return@submit
			}
			val apng = Apng.isAnimated(bytes)
			val gif = isGif(bytes)
			tell("bytes:$url", "picture ${short(url)}: ${bytes.size} bytes, apng=$apng gif-or-webp=$gif")
			var frames: Frames? = null
			if (Apng.isAnimated(bytes)) {
				val strip = Apng.decode(
					bytes,
					if (tile) side.coerceIn(32, 220) else MAX_SIDE,
					if (tile) TILE_FRAMES else MAX_FRAMES,
				)
				if (strip != null) {
					val bitmap = try {
						Bitmap.createBitmap(strip.pixels, strip.stripWidth, strip.frameHeight, Bitmap.Config.ARGB_8888)
					} catch (error: Throwable) {
						null
					}
					if (bitmap != null) {
						tell(
							"done:$url",
							"picture ${short(url)}: apng opened, ${strip.frameCount} frames " +
								"${strip.frameWidth}x${strip.frameHeight}",
						)
						frames = Frames(
							strip = bitmap,
							frameWidth = strip.frameWidth,
							frameHeight = strip.frameHeight,
							frameCount = strip.frameCount,
							delays = strip.delays,
							origin = SystemClock.uptimeMillis(),
						)
					}
				}
			}
			var animated: Drawable? = null
			if (frames == null && isGif(bytes) && Build.VERSION.SDK_INT >= 28) {
				animated = Gif.drawable(bytes, short(url), tile)
				if (animated != null) gifs.put(url, bytes)
			}
			val still = if (frames == null && animated == null) {
				try {
					BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
				} catch (error: Throwable) {
					null
				}
			} else {
				null
			}
			if (frames != null || animated != null) decoded.incrementAndGet()
			if (frames == null) {
				tell(
					"done:$url",
					when {
						animated != null -> "picture ${short(url)}: animation drawable ${animated.javaClass.simpleName}"
						still != null -> "picture ${short(url)}: still ${still.width}x${still.height}"
						else -> "picture ${short(url)}: nothing decoded"
					},
				)
			}
			main.post {
				val decoded = frames
				when {
					decoded != null -> {
						cache.put(cacheKey, decoded)
						failed.remove(cacheKey)
						ready(Motion(decoded, short(url), tile), null)
					}

					animated != null -> {
						failed.remove(cacheKey)
						ready(animated, null)
					}

					still != null -> {
						Pictures.put(url, still)
						failed.remove(cacheKey)
						ready(null, still)
					}

					else -> {
						failed[cacheKey] = System.currentTimeMillis()
						failedNow?.invoke()
					}
				}
			}
		}
	}
}
