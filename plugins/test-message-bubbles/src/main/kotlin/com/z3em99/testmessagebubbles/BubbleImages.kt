package com.z3em99.testmessagebubbles

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * Downloads and caches the picture a bubble can be filled with.
 *
 * Never touches the network on the main thread: the request runs on a small pool, the bitmap goes into an LRU cache
 * keyed by URL, and the callback runs on the main thread so the row can be redrawn. A failure is retried once and
 * then remembered, so a broken URL is not fetched on every scroll.
 */
internal object BubbleImages {
    private const val MAX_CACHE_BYTES = 8 * 1024 * 1024

    private val cache = object : LruCache<String, Bitmap>(MAX_CACHE_BYTES) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    private val attempts = HashMap<String, AtomicInteger>()
    private val executor = Executors.newFixedThreadPool(2)
    private val mainHandler = Handler(Looper.getMainLooper())

    fun cached(url: String): Bitmap? = cache.get(url)

    fun load(url: String, onLoaded: () -> Unit) {
        if (url.isEmpty() || cache.get(url) != null) return

        val attempt = attempts.getOrPut(url) { AtomicInteger(0) }
        if (attempt.get() >= 2) return
        if (attempt.getAndIncrement() != 0) return

        executor.execute {
            val bitmap = download(url)
            if (bitmap != null) {
                cache.put(url, bitmap)
            } else {
                // One retry, then the URL is left alone.
                executor.execute {
                    val retried = download(url)
                    if (retried != null) cache.put(url, retried) else attempt.set(2)
                    mainHandler.post(onLoaded)
                }
                return@execute
            }
            mainHandler.post(onLoaded)
        }
    }

    fun clear() {
        cache.evictAll()
        attempts.clear()
    }

    private fun download(url: String): Bitmap? = runCatching {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 8000
        connection.readTimeout = 8000
        connection.instanceFollowRedirects = true
        connection.setRequestProperty("User-Agent", "Valenced-TestMessageBubbles")
        connection.inputStream.use { BitmapFactory.decodeStream(it) }
    }.getOrNull()
}
