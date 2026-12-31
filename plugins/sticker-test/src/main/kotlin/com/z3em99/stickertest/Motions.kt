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

package com.z3em99.stickertest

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
internal class Motion(private val frames: Frames, private val label: String = "") : Drawable(), Stoppable {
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
		if (!Motions.reserve()) {
			Motions.tell("cap:$label", "animation waiting: $label (already ${Motions.moving} moving)")
			return
		}
		Motions.tell("play:$label", "animation started: $label, ${frames.frameCount} frames")
		ticking = true
		Motions.watch(this)
		handler.postDelayed(tick, TICK_MS)
	}

	private fun stop() {
		if (!ticking) return
		ticking = false
		handler.removeCallbacks(tick)
		Motions.forget(this)
		Motions.release()
	}

	override fun halt() = stop()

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
internal class Framed(private val inner: Drawable, private val label: String = "") : Drawable(), Stoppable {
	private var ticking = false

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
		if (!Motions.reserve()) {
			Motions.tell("cap:$label", "gif waiting: $label (already ${Motions.moving} moving)")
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
			Motions.release()
		}
	}

	private fun stop() {
		if (!ticking) return
		ticking = false
		try {
			(inner as? AnimatedImageDrawable)?.stop()
		} catch (error: Throwable) {
			// A stopped animation that will not stop is not worth a crash in the panel.
		}
		Motions.forget(this)
		Motions.release()
	}

	override fun halt() = stop()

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
internal class Sized(private val inner: Drawable, private val size: Int) : Drawable() {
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
	fun drawable(bytes: ByteArray, label: String = ""): Drawable? {
		if (Build.VERSION.SDK_INT < 28) return null
		return try {
			val decoded = ImageDecoder.decodeDrawable(ImageDecoder.createSource(ByteBuffer.wrap(bytes)))
			if (decoded is AnimatedImageDrawable) {
				decoded.repeatCount = AnimatedImageDrawable.REPEAT_INFINITE
				Framed(decoded, label)
			} else {
				decoded
			}
		} catch (error: Throwable) {
			null
		}
	}

}

/** Something that can be told to stop: a row that is about to be thrown away. */
internal interface Stoppable {
	fun halt()
}

/** The decoded stickers, and the work that decodes them. */
internal object Motions {
	/** A sticker animation is a few megabytes of bitmap; two or three of them are worth keeping. */
	private const val BUDGET_BYTES = 16 * 1024 * 1024
	private const val MAX_SIDE = 160
	private const val MAX_FRAMES = 60

	/** How many stickers may move at once. A chat full of them must not turn into a fan. */
	private const val MAX_PLAYING = 8

	private val cache = LruStore<Frames>(BUDGET_BYTES) { it.byteCount }
	// A GIF is small and the framework wants the whole file again for each view, so the bytes are
	// kept and a drawable is built from them when a row asks.
	private val gifs = LruStore<ByteArray>(4 * 1024 * 1024) { it.size }
	private val loading = java.util.Collections.synchronizedSet(HashSet<String>())
	private val pool = BoundedPool(3)
	private val main = Handler(Looper.getMainLooper())
	private val playing = java.util.concurrent.atomic.AtomicInteger(0)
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

	/** Whether these bytes are a GIF, read here so [Gif] is never loaded on a phone without it. */
	private fun isGif(bytes: ByteArray): Boolean =
		bytes.size > 6 && bytes[0] == 'G'.code.toByte() && bytes[1] == 'I'.code.toByte() &&
			bytes[2] == 'F'.code.toByte() && bytes[3] == '8'.code.toByte()

	/**
	 * A new drawable over what is already in hand - the APNG's frames, or the GIF itself - or null
	 * when this url has not been decoded yet.
	 */
	fun cached(url: String): Drawable? {
		cache.get(url)?.let { return Motion(it, short(url)) }
		gifs.get(url)?.let { return Gif.drawable(it, short(url)) }
		return null
	}

	/** How many stickers are moving right now, for the log. */
	val moving: Int get() = playing.get()

	// One line per url: an emoji that stays still has to say in the log which step it stopped at,
	// instead of leaving the next build to guess.
	private val told = java.util.Collections.synchronizedSet(HashSet<String>())

	internal fun tell(key: String, line: String) {
		if (!told.add(key)) return
		try {
			Overlay.note(line)
		} catch (error: Throwable) {
			// A log line is never worth a throw inside the panel.
		}
	}

	/** The last part of a url, which is the only part a log needs: emojis/123.gif?size=48. */
	internal fun short(url: String): String = url.substringAfterLast('/').take(48)

	internal fun reserve(): Boolean {
		while (true) {
			val now = playing.get()
			if (now >= MAX_PLAYING) return false
			if (playing.compareAndSet(now, now + 1)) return true
		}
	}

	internal fun release() {
		while (true) {
			val now = playing.get()
			if (now <= 0) return
			if (playing.compareAndSet(now, now - 1)) return
		}
	}

	/**
	 * The picture for this url, decoded once.
	 *
	 * [ready] is handed a [Motion] when the file is an animation, and a plain [Bitmap] when it is not;
	 * either way the caller draws something. A url that just failed is left alone for a minute, the
	 * same as the still pictures.
	 */
	fun load(url: String, ready: (Drawable?, Bitmap?) -> Unit, failedNow: (() -> Unit)? = null) {
		cached(url)?.let {
			ready(it, null)
			return
		}
		val failedAt = failed[url]
		if (failedAt != null && System.currentTimeMillis() - failedAt < 60_000L) {
			failedNow?.invoke()
			return
		}
		if (!loading.add(url)) return
		pool.submit {
			val bytes = Pictures.bytes(url)
			loading.remove(url)
			if (bytes == null) {
				tell("bytes:$url", "picture ${short(url)}: download failed")
				failed[url] = System.currentTimeMillis()
				main.post { failedNow?.invoke() }
				return@submit
			}
			val apng = Apng.isAnimated(bytes)
			val gif = isGif(bytes)
			tell("bytes:$url", "picture ${short(url)}: ${bytes.size} bytes, apng=$apng gif=$gif")
			var frames: Frames? = null
			if (Apng.isAnimated(bytes)) {
				val strip = Apng.decode(bytes, MAX_SIDE, MAX_FRAMES)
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
				animated = Gif.drawable(bytes, short(url))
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
			if (frames == null) {
				tell(
					"done:$url",
					when {
						animated != null -> "picture ${short(url)}: gif drawable ${animated.javaClass.simpleName}"
						still != null -> "picture ${short(url)}: still ${still.width}x${still.height}"
						else -> "picture ${short(url)}: nothing decoded"
					},
				)
			}
			main.post {
				val decoded = frames
				when {
					decoded != null -> {
						cache.put(url, decoded)
						failed.remove(url)
						ready(Motion(decoded, short(url)), null)
					}

					animated != null -> {
						failed.remove(url)
						ready(animated, null)
					}

					still != null -> {
						Pictures.put(url, still)
						failed.remove(url)
						ready(null, still)
					}

					else -> {
						failed[url] = System.currentTimeMillis()
						failedNow?.invoke()
					}
				}
			}
		}
	}
}
