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
import android.os.Handler
import android.os.Looper
import android.os.SystemClock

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
internal class Motion(private val frames: Frames) : Drawable() {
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
		if (!Motions.reserve()) return
		ticking = true
		handler.postDelayed(tick, TICK_MS)
	}

	private fun stop() {
		if (!ticking) return
		ticking = false
		handler.removeCallbacks(tick)
		Motions.release()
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

/** The decoded stickers, and the work that decodes them. */
internal object Motions {
	/** A sticker animation is a few megabytes of bitmap; two or three of them are worth keeping. */
	private const val BUDGET_BYTES = 16 * 1024 * 1024
	private const val MAX_SIDE = 160
	private const val MAX_FRAMES = 60

	/** How many stickers may move at once. A chat full of them must not turn into a fan. */
	private const val MAX_PLAYING = 8

	private val cache = LruStore<Frames>(BUDGET_BYTES) { it.byteCount }
	private val loading = java.util.Collections.synchronizedSet(HashSet<String>())
	private val pool = BoundedPool(3)
	private val main = Handler(Looper.getMainLooper())
	private val playing = java.util.concurrent.atomic.AtomicInteger(0)
	private val failed = java.util.concurrent.ConcurrentHashMap<String, Long>()

	/** A new drawable over frames already in hand, or null when this url has not been decoded. */
	fun cached(url: String): Motion? = cache.get(url)?.let { Motion(it) }

	/** How many stickers are moving right now, for the log. */
	val moving: Int get() = playing.get()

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
	fun load(url: String, ready: (Motion?, Bitmap?) -> Unit, failedNow: (() -> Unit)? = null) {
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
				failed[url] = System.currentTimeMillis()
				main.post { failedNow?.invoke() }
				return@submit
			}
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
			val still = if (frames == null) {
				try {
					BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
				} catch (error: Throwable) {
					null
				}
			} else {
				null
			}
			main.post {
				val decoded = frames
				when {
					decoded != null -> {
						cache.put(url, decoded)
						failed.remove(url)
						ready(Motion(decoded), null)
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
