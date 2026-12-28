@file:JvmName("ChatBubblesPlugin")

package com.z3em99.chatbubbles

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.LinearGradient
import android.graphics.PixelFormat
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.ColorFilter
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import app.valenced.plugins.PluginScope
import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeMethod
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject

/**
 * Floating Bubbles, proof of concept, next build.
 *
 * Two system windows: the round bubble (TYPE_APPLICATION_OVERLAY) and, when it is tapped, a panel
 * holding the chat's recent messages and a field to reply in. The chat data comes from the plugin's
 * JavaScript half, which reads Discord's own stores and hands it over as JSON; a reply typed in the
 * panel is left in a slot the script picks up and sends.
 *
 * Nothing here throws into Discord: every window call is caught and logged.
 */

private const val TAG = "ChatBubbles"
private const val ID = "com.z3em99.chat-bubbles"
private const val BUBBLE_DP = 56f
private const val MAX_BUBBLE_DP = 72f
private const val LOG_LIMIT = 200
private const val STATE_FILE = "state.txt"

val chatBubbles = plugin {
    start {
        Overlay.start(this)
        registerNativeMethod("$ID.state") { args -> Overlay.snapshot() }
        registerNativeMethod("$ID.setEnabled") { args -> Overlay.setEnabled(args.firstOrNull() == true) }
        registerNativeMethod("$ID.openOverlaySettings") { args ->
            Overlay.openOverlaySettings()
            null
        }
        registerNativeMethod("$ID.log") { args -> Overlay.logText() }
        registerNativeMethod("$ID.clearLog") { args ->
            Overlay.clearLog()
            null
        }
        registerNativeMethod("$ID.permission") { args -> Overlay.permissionOnly() }
        registerNativeMethod("$ID.pushChat") { args -> Overlay.pushChat(args.firstOrNull() as? String) }
        registerNativeMethod("$ID.takeSend") { args -> Overlay.takePendingSend() }
        registerNativeMethod("$ID.setOptions") { args -> Overlay.setOptions(args.firstOrNull() as? String) }
        registerNativeMethod("$ID.takeHideRequest") { args -> Overlay.takeHideRequest() }
        registerNativeMethod("$ID.closePanel") { args ->
            Overlay.closePanel("closed by the script")
            null
        }
    }

    stop {
        Overlay.stop()
    }
}

internal data class ChatMessage(val author: String, val text: String, val mine: Boolean)

internal data class ChatSnapshot(
    val channelId: String,
    val channelName: String,
    val avatarUrl: String,
    val unread: Int,
    val messages: List<ChatMessage>,
)

internal object Overlay {
    private val lock = Any()
    private val lines = ArrayList<String>()
    private val main = Handler(Looper.getMainLooper())

    private var scope: PluginScope? = null
    private var appContext: Context? = null
    private var activity: Activity? = null
    private var bubbleWindow: WindowManager? = null
    private var bubbleParams: WindowManager.LayoutParams? = null
    private var bubbleView: BubbleView? = null
    private var panelWindow: WindowManager? = null
    private var panelParams: WindowManager.LayoutParams? = null
    private var panelView: PanelView? = null

    private var enabled = false
    private var lastError: String? = null
    private var chat: ChatSnapshot? = null
    private var avatar: Bitmap? = null
    private var avatarFor: String = ""
    private var pendingSend: String? = null
    private var panelOpen = false
    private var sizeDp = BUBBLE_DP
    private var badge = true
    private var hideRequested = false
    private var inForeground = false
    private var muted = false
    private var hideUntilMessage = true
    private var hideWasPermanent = false
    private var resumed = 0
    private var lifecycle: Application.ActivityLifecycleCallbacks? = null
    private var opacity = 100
    private var onlyUnread = false

    // ------------------------------------------------------------------ lifecycle

    fun start(pluginScope: PluginScope) {
        scope = pluginScope
        enabled = readEnabled(pluginScope)
        note("native half loaded (${pluginScope.manifest.id}, package ${pluginScope.appInfo.packageName})")
        note("saved switch: ${if (enabled) "on" else "off"}")

        pluginScope.withAppContext { context ->
            appContext = context.applicationContext
            note("app context ready (${context.packageName})")
            watchLifecycle(context.applicationContext)
        }

        pluginScope.withAppActivity { act ->
            activity = act
            note("activity ready (${act.javaClass.name})")
            if (enabled) addBubble(act)
        }
    }

    fun stop() {
        unwatchLifecycle()
        closePanel("plugin stopped")
        removeBubble("plugin stopped")
        note("native half stopped")
        scope = null
    }

    fun setEnabled(value: Boolean): Map<String, Any?> {
        enabled = value
        writeEnabled(value)
        note(if (value) "switch on" else "switch off")

        if (!value) closePanel("switch off")
        updateVisibility()

        return snapshot()
    }

    // ------------------------------------------------------------------ chat data from the script

    fun pushChat(json: String?): Map<String, Any?> {
        if (json == null || json.isEmpty()) return snapshot()

        val parsed = try {
            parse(json)
        } catch (t: Throwable) {
            note("could not read the chat from the script: ${t.javaClass.simpleName}: ${t.message}")
            return snapshot()
        }

        val previous = chat
        chat = parsed
        if (previous?.channelId != parsed.channelId) {
            note("chat set to ${parsed.channelName} (${parsed.channelId}), ${parsed.messages.size} messages")
        }

        loadAvatar(parsed.avatarUrl)

        if (muted && parsed.unread > 0) {
            muted = false
            note("a new message arrived; the bubble comes back")
        }

        main.post {
            bubbleView?.setUnread(parsed.unread)
            bubbleView?.invalidate()
            if (panelOpen) panelView?.show(parsed, avatar)
            updateVisibility()
        }

        return snapshot()
    }

    /** Size and badge, as the settings page sets them. */
    fun setOptions(json: String?): Map<String, Any?> {
        if (json == null || json.isEmpty()) return snapshot()
        try {
            val root = JSONObject(json)
            if (root.has("sizeDp")) {
                val wanted = root.optInt("sizeDp", sizeDp.toInt()).toFloat().coerceIn(40f, 72f)
                if (wanted != sizeDp) {
                    sizeDp = wanted
                    note("bubble size set to ${sizeDp.toInt()} dp")
                    // Resized where it stands: no remove and re-add, so it neither moves nor flickers.
                    main.post { resizeBubble() }
                }
            }
            if (root.has("opacity")) {
                val wanted = root.optInt("opacity", opacity).coerceIn(0, 100)
                if (wanted != opacity) {
                    opacity = wanted
                    note("bubble opacity set to $opacity")
                    main.post {
                        bubbleView?.setOpacity(opacity)
                        bubbleView?.invalidate()
                    }
                }
            }
            if (root.has("onlyUnread")) {
                val wanted = root.optBoolean("onlyUnread", onlyUnread)
                if (wanted != onlyUnread) {
                    onlyUnread = wanted
                    note(if (onlyUnread) "bubble shows only with unread messages" else "bubble always visible")
                    updateVisibility()
                }
            }
            if (root.has("hideUntilMessage")) {
                val wanted = root.optBoolean("hideUntilMessage", hideUntilMessage)
                if (wanted != hideUntilMessage) {
                    hideUntilMessage = wanted
                    note("Hide bubble ${if (hideUntilMessage) "hides until the next message" else "turns the bubble off"}")
                }
            }
            if (root.has("badge")) {
                val wanted = root.optBoolean("badge", badge)
                if (wanted != badge) {
                    badge = wanted
                    note("unread badge ${if (badge) "on" else "off"}")
                    main.post {
                        bubbleView?.setBadge(badge)
                        bubbleView?.invalidate()
                    }
                }
            }
        } catch (t: Throwable) {
            note("could not read the options: ${t.javaClass.simpleName}: ${t.message}")
        }
        return snapshot()
    }

    fun takePendingSend(): String? {
        val text = pendingSend
        pendingSend = null
        if (text != null) note("the script took the reply (${text.length} characters)")
        return text
    }

    private fun parse(json: String): ChatSnapshot {
        val root = JSONObject(json)
        val array = root.optJSONArray("messages") ?: JSONArray()
        val messages = ArrayList<ChatMessage>(array.length())
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            messages.add(
                ChatMessage(
                    author = item.optString("author", ""),
                    text = item.optString("text", ""),
                    mine = item.optBoolean("mine", false),
                ),
            )
        }
        return ChatSnapshot(
            channelId = root.optString("channelId", ""),
            channelName = root.optString("channelName", ""),
            avatarUrl = root.optString("avatarUrl", ""),
            unread = root.optInt("unread", 0),
            messages = messages,
        )
    }

    /** Downloads the avatar once per URL, off the main thread. */
    private fun loadAvatar(url: String) {
        if (url.isEmpty() || url == avatarFor) return
        avatarFor = url
        Thread {
            val bitmap = download(url)
            if (bitmap == null) {
                note("the avatar did not download ($url)")
                return@Thread
            }
            avatar = bitmap
            note("avatar loaded (${bitmap.width}x${bitmap.height})")
            main.post {
                bubbleView?.setAvatar(bitmap)
                bubbleView?.invalidate()
                if (panelOpen) chat?.let { current -> panelView?.show(current, bitmap) }
            }
        }.start()
    }

    private fun download(url: String): Bitmap? = try {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 8000
            readTimeout = 8000
            instanceFollowRedirects = true
        }
        connection.inputStream.use { BitmapFactory.decodeStream(it) }
    } catch (t: Throwable) {
        note("avatar download failed: ${t.javaClass.simpleName}: ${t.message}")
        null
    }

    // ------------------------------------------------------------------ the bubble window

    private fun addBubble(act: Activity) {
        main.post {
            val context = appContext ?: act.applicationContext
            // Quiet on purpose: this runs on every poll, and a line each time buries the log.
            if (bubbleView != null) return@post

            if (!Settings.canDrawOverlays(context)) {
                lastError = "Display over other apps is not allowed for ${context.packageName}"
                note(lastError ?: "")
                note("open Display over other apps and allow ${context.packageName}, then turn the switch on again")
                return@post
            }

            val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
            if (windowManager == null) {
                lastError = "no WindowManager from ${context.packageName}"
                note(lastError ?: "")
                return@post
            }

            // The window stays at the largest bubble size and the circle is drawn inside it, so the
            // slider only redraws: no window churn, no flicker, and the picture and badge scale with it.
            val size = (MAX_BUBBLE_DP * context.resources.displayMetrics.density).toInt()
            val layout = WindowManager.LayoutParams(
                size,
                size,
                overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT,
            )
            layout.gravity = Gravity.TOP or Gravity.START
            val metrics = context.resources.displayMetrics
            layout.x = (metrics.widthPixels - size - (16 * metrics.density).toInt()).coerceAtLeast(0)
            layout.y = metrics.heightPixels / 3

            val view = BubbleView(context)
            view.setSize(sizeDp)
            view.setUnread(chat?.unread ?: 0)
            view.setBadge(badge)
            view.setOpacity(opacity)
            avatar?.let { view.setAvatar(it) }
            installBubbleTouch(view, windowManager, layout)

            try {
                windowManager.addView(view, layout)
                bubbleWindow = windowManager
                bubbleParams = layout
                bubbleView = view
                lastError = null
                note("window added: TYPE_APPLICATION_OVERLAY=${WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY}, layout.type=${layout.type}, ${size}px at (${layout.x},${layout.y})")
                note("package=${context.packageName} canDrawOverlays=true")
            } catch (t: Throwable) {
                lastError = "addView failed: ${t.javaClass.simpleName}: ${t.message}"
                note(lastError ?: "")
                Log.w(TAG, "addView failed", t)
            }
        }
    }

    /** Discord in the front means the bubble steps aside: he has the chat itself there. */
    private fun watchLifecycle(context: Context) {
        if (lifecycle != null) return
        val application = context as? Application ?: run {
            note("no Application to watch; the bubble stays out even inside Discord")
            return
        }
        val callbacks = object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(activity: Activity) {
                resumed += 1
                setForeground(true)
            }

            override fun onActivityPaused(activity: Activity) {
                resumed = (resumed - 1).coerceAtLeast(0)
                if (resumed == 0) setForeground(false)
            }

            override fun onActivityCreated(activity: Activity, state: android.os.Bundle?) {}
            override fun onActivityStarted(activity: Activity) {}
            override fun onActivityStopped(activity: Activity) {}
            override fun onActivitySaveInstanceState(activity: Activity, state: android.os.Bundle) {}
            override fun onActivityDestroyed(activity: Activity) {}
        }
        try {
            application.registerActivityLifecycleCallbacks(callbacks)
            lifecycle = callbacks
            note("watching Discord's activity: the bubble hides while Discord is in front")
        } catch (t: Throwable) {
            note("could not watch the activity: ${t.javaClass.simpleName}: ${t.message}")
        }
    }

    private fun unwatchLifecycle() {
        val callbacks = lifecycle ?: return
        lifecycle = null
        try {
            (appContext as? Application)?.unregisterActivityLifecycleCallbacks(callbacks)
        } catch (t: Throwable) {
            note("could not stop watching the activity: ${t.message}")
        }
    }

    private fun setForeground(value: Boolean) {
        if (inForeground == value) return
        inForeground = value
        if (value) {
            note("Discord came to the front; the bubble steps aside")
            closePanel("Discord came to the front")
        } else {
            note("Discord went to the back; the bubble comes back")
        }
        updateVisibility()
    }

    /** Draws the bubble at its new size where it stands. The window itself never changes. */
    private fun resizeBubble() {
        val view = bubbleView ?: return
        view.setSize(sizeDp)
        view.requestLayout()
        view.invalidate()
    }

    /** Adds or removes the bubble to match the switch, the unread count and the mode. */
    private fun updateVisibility() {
        main.post {
            if (!enabled) {
                removeBubble("switch off")
                return@post
            }
            val shouldShow = !inForeground && !muted &&
                (!onlyUnread || (chat?.unread ?: 0) > 0 || panelOpen)
            if (shouldShow) {
                val act = activity
                if (act != null) {
                    addBubble(act)
                } else {
                    note("no activity yet; the bubble goes up as soon as one is ready")
                    scope?.withAppActivity { ready ->
                        activity = ready
                        if (enabled) addBubble(ready)
                    }
                }
            } else {
                val reason = when {
                    inForeground -> "Discord is in the front"
                    muted -> "hidden until a new message"
                    onlyUnread && (chat?.unread ?: 0) == 0 -> "no unread messages"
                    else -> "switch off"
                }
                removeBubble(reason)
            }
        }
    }

    private fun removeBubble(reason: String) {
        main.post {
            val view = bubbleView
            val windowManager = bubbleWindow
            bubbleView = null
            bubbleParams = null
            bubbleWindow = null
            if (view == null || windowManager == null) return@post
            try {
                windowManager.removeView(view)
                note("window removed ($reason)")
            } catch (t: Throwable) {
                note("removeView failed: ${t.javaClass.simpleName}: ${t.message}")
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun overlayType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            WindowManager.LayoutParams.TYPE_PHONE
        }

    private fun installBubbleTouch(view: View, windowManager: WindowManager, layout: WindowManager.LayoutParams) {
        val slop = ViewConfiguration.get(view.context).scaledTouchSlop
        var startX = 0
        var startY = 0
        var downRawX = 0f
        var downRawY = 0f
        var dragged = false

        view.setOnTouchListener { touched, event ->
            // With the panel open the bubble holds still: a tap closes the panel, a drag does nothing.
            if (panelOpen) {
                return@setOnTouchListener when (event.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        downRawX = event.rawX
                        downRawY = event.rawY
                        dragged = false
                        touched.isPressed = true
                        true
                    }

                    MotionEvent.ACTION_MOVE -> {
                        if (abs(event.rawX - downRawX) > slop || abs(event.rawY - downRawY) > slop) dragged = true
                        true
                    }

                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        touched.isPressed = false
                        if (!dragged) closePanel("bubble tapped while the panel was open")
                        true
                    }

                    else -> false
                }
            }

            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    startX = layout.x
                    startY = layout.y
                    downRawX = event.rawX
                    downRawY = event.rawY
                    dragged = false
                    touched.isPressed = true
                    true
                }

                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - downRawX).toInt()
                    val dy = (event.rawY - downRawY).toInt()
                    if (!dragged && (abs(dx) > slop || abs(dy) > slop)) dragged = true
                    if (dragged) {
                        val metrics = touched.context.resources.displayMetrics
                        layout.x = (startX + dx).coerceIn(0, (metrics.widthPixels - layout.width).coerceAtLeast(0))
                        layout.y = (startY + dy).coerceIn(0, (metrics.heightPixels - layout.height).coerceAtLeast(0))
                        try {
                            windowManager.updateViewLayout(touched, layout)
                        } catch (t: Throwable) {
                            note("updateViewLayout failed: ${t.javaClass.simpleName}: ${t.message}")
                        }
                    }
                    true
                }

                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    touched.isPressed = false
                    if (dragged) {
                        note("bubble dragged to (${layout.x},${layout.y})")
                    } else {
                        note("bubble tapped at (${layout.x},${layout.y})")
                        togglePanel()
                    }
                    true
                }

                else -> false
            }
        }
    }

    /**
     * The panel's Hide bubble button: the same thing as turning the switch off, so the settings page
     * shows it off and he can bring it back from there.
     */
    /** "temporary" when the bubble comes back on the next message, "off" when the switch went off. */
    fun takeHideRequest(): String? {
        if (!hideRequested) return null
        hideRequested = false
        return if (hideWasPermanent) "off" else "temporary"
    }

    fun hideFromPanel() {
        hideRequested = true
        if (hideUntilMessage) {
            hideWasPermanent = false
            muted = true
            note("bubble hidden until the next message")
        } else {
            hideWasPermanent = true
            enabled = false
            writeEnabled(false)
            note("bubble hidden from the panel; the switch in settings is now off")
        }
        closePanel("hidden from the panel")
        removeBubble("hidden from the panel")
    }

    // ------------------------------------------------------------------ the panel window

    fun togglePanel() {
        if (panelOpen) {
            closePanel("bubble tapped again")
        } else {
            openPanel()
        }
    }

    private fun openPanel() {
        main.post {
            val context = appContext ?: activity?.applicationContext ?: return@post
            if (panelView != null) return@post

            if (!Settings.canDrawOverlays(context)) {
                note("the panel needs Display over other apps as well")
                return@post
            }

            val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
            if (windowManager == null) {
                note("no WindowManager for the panel")
                return@post
            }

            val metrics = context.resources.displayMetrics
            val density = metrics.density
            val width = (metrics.widthPixels - 32 * density).toInt().coerceAtMost((340 * density).toInt())
            val bubbleSize = (sizeDp * density).toInt()
            val gap = (10 * density).toInt()
            val keyboard = (metrics.heightPixels * 0.32f).toInt()
            val windowSize = (MAX_BUBBLE_DP * density).toInt()
            val windowInset = ((windowSize - bubbleSize) / 2).coerceAtLeast(0)
            val bubbleTop = (bubbleParams?.y ?: 0) + windowInset
            val bubbleBottom = bubbleTop + bubbleSize
            val roomBelow = metrics.heightPixels - keyboard - bubbleBottom - gap
            val roomAbove = bubbleTop - gap
            val desired = (metrics.heightPixels * 0.45f).toInt()
            val smallest = (metrics.heightPixels * 0.28f).toInt()
            // Sit on the side with more room, and never overlap the bubble.
            val below = roomBelow >= desired || roomBelow >= roomAbove
            var height = if (below) minOf(desired, maxOf(roomBelow, smallest)) else minOf(desired, maxOf(roomAbove, smallest))

            val layout = WindowManager.LayoutParams(
                width,
                height,
                overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT,
            )
            layout.gravity = Gravity.TOP or Gravity.START
            val bubble = bubbleParams
            val bubbleCentre = (bubble?.x ?: 0) + (MAX_BUBBLE_DP * density).toInt() / 2
            layout.x = (bubbleCentre - width / 2).coerceIn(0, (metrics.widthPixels - width).coerceAtLeast(0))
            var top = if (below) bubbleBottom + gap else bubbleTop - gap - height
            top = top.coerceIn(0, (metrics.heightPixels - height).coerceAtLeast(0))
            if (top < bubbleBottom && top + height > bubbleTop) {
                // Clamping pushed it back over the bubble: step to the other side.
                top = if (bubbleBottom + gap + height <= metrics.heightPixels) {
                    bubbleBottom + gap
                } else {
                    (bubbleTop - gap - height).coerceAtLeast(0)
                }
            }
            layout.y = top
            note("panel placed ${if (below) "below" else "above"} the bubble at (${layout.x},${layout.y}), ${width}x${height}px")
            layout.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or
                WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED

            // Real blur of what is behind the panel, where the system allows it for an overlay window.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                try {
                    val crossWindow = windowManager.isCrossWindowBlurEnabled
                    layout.flags = layout.flags or WindowManager.LayoutParams.FLAG_BLUR_BEHIND
                    layout.blurBehindRadius = (24 * density).toInt()
                    note("panel blur asked for: radius ${(24 * density).toInt()}px, cross-window blur ${if (crossWindow) "on" else "off"} on this device")
                } catch (t: Throwable) {
                    note("panel blur not available: ${t.javaClass.simpleName}: ${t.message}")
                }
            } else {
                note("panel blur not available below Android 12; the glass is the tint alone")
            }

            val view = PanelView(
                context,
                onSend = { text ->
                    pendingSend = text
                    note("reply handed to the script (${text.length} characters)")
                },
                onHide = { hideFromPanel() },
                onClose = { closePanel("the X in the panel") },
            )
            view.show(chat, avatar)

            try {
                windowManager.addView(view, layout)
                panelWindow = windowManager
                panelParams = layout
                panelView = view
                panelOpen = true
                note("panel opened at (${layout.x},${layout.y}), ${width}x${height}px")
            } catch (t: Throwable) {
                note("the panel did not open: ${t.javaClass.simpleName}: ${t.message}")
                Log.w(TAG, "panel addView failed", t)
            }
        }
    }

    fun closePanel(reason: String) {
        main.post {
            val view = panelView
            val windowManager = panelWindow
            panelView = null
            panelParams = null
            panelWindow = null
            panelOpen = false
            if (view == null || windowManager == null) return@post
            try {
                windowManager.removeView(view)
                note("panel closed ($reason)")
            } catch (t: Throwable) {
                note("panel removeView failed: ${t.javaClass.simpleName}: ${t.message}")
            }
        }
    }

    // ------------------------------------------------------------------ permission

    fun openOverlaySettings() {
        val context = appContext ?: activity?.applicationContext
        if (context == null) {
            note("no app context yet, so the permission screen cannot open")
            return
        }

        val packageName = context.packageName
        val direct = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
        direct.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(direct)
            note("opened Display over other apps for $packageName")
            return
        } catch (t: Throwable) {
            note("could not open the page for $packageName: ${t.javaClass.simpleName}: ${t.message}")
        }

        val fallback = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(fallback)
            note("opened the overlay app list instead")
        } catch (t: Throwable) {
            note("the overlay list did not open either: ${t.javaClass.simpleName}: ${t.message}")
        }
    }

    fun permissionOnly(): Map<String, Any?> {
        val context = appContext ?: activity?.applicationContext
        return mapOf(
            "granted" to (context != null && Settings.canDrawOverlays(context)),
            "package" to (context?.packageName ?: ""),
        )
    }

    fun snapshot(): Map<String, Any?> {
        val context = appContext ?: activity?.applicationContext
        val granted = context != null && Settings.canDrawOverlays(context)
        return mapOf(
            "enabled" to enabled,
            "window" to (bubbleView != null),
            "panel" to panelOpen,
            "permission" to granted,
            "package" to (context?.packageName ?: ""),
            "type" to WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            "unread" to (chat?.unread ?: 0),
            "channel" to (chat?.channelName ?: ""),
            "channelId" to (chat?.channelId ?: ""),
            "sizeDp" to sizeDp.toInt(),
            "badge" to badge,
            "opacity" to opacity,
            "onlyUnread" to onlyUnread,
            "muted" to muted,
            "error" to lastError,
        )
    }

    // ------------------------------------------------------------------ state on disk

    private fun stateFile(pluginScope: PluginScope): File = File(pluginScope.storageDir, STATE_FILE)

    private fun readEnabled(pluginScope: PluginScope): Boolean = try {
        val file = stateFile(pluginScope)
        file.isFile && file.readText().trim() == "on"
    } catch (t: Throwable) {
        note("could not read the saved switch: ${t.message}")
        false
    }

    private fun writeEnabled(value: Boolean) {
        val pluginScope = scope ?: return
        try {
            pluginScope.storageDir.mkdirs()
            stateFile(pluginScope).writeText(if (value) "on" else "off")
        } catch (t: Throwable) {
            note("could not save the switch: ${t.message}")
        }
    }

    // ------------------------------------------------------------------ log

    fun note(line: String) {
        synchronized(lock) {
            lines.add(line)
            while (lines.size > LOG_LIMIT) lines.removeAt(0)
        }
        Log.i(TAG, line)
    }

    fun logText(): String = synchronized(lock) {
        if (lines.isEmpty()) "Floating Bubbles: nothing logged yet." else lines.joinToString("\n")
    }

    fun clearLog() {
        synchronized(lock) { lines.clear() }
        note("log cleared")
    }
}

/** The bubble: the chat's avatar in a circle, with the unread count on the corner. */
internal class BubbleView(context: Context) : View(context) {
    private val density = context.resources.displayMetrics.density
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF5865F2.toInt() }
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        style = Paint.Style.STROKE
        strokeWidth = 2f * density
    }
    private val placeholder = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        style = Paint.Style.STROKE
        strokeWidth = 2f * density
    }
    private val avatarPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { isFilterBitmap = true }
    private val badgeFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFF23F43.toInt() }
    private val badgeRing = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        style = Paint.Style.STROKE
        strokeWidth = 1.5f * density
    }
    private val badgeRect = RectF()
    private val badgeText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
        typeface = Typeface.DEFAULT_BOLD
    }
    private val oval = RectF()
    private val clip = Path()
    private var unread = 0
    private var showBadge = true
    private var circleSize = 56f * density
    private var fillOpacity = 100
    private var avatar: Bitmap? = null

    init {
        setBackgroundColor(Color.TRANSPARENT)
        isClickable = true
    }

    fun setUnread(count: Int) {
        unread = count
    }

    /** The bubble's diameter in dp, drawn inside a window that always holds the largest one. */
    fun setSize(dp: Float) {
        circleSize = dp * density
    }

    fun setAvatar(bitmap: Bitmap?) {
        avatar = bitmap
    }

    fun setBadge(show: Boolean) {
        showBadge = show
    }

    fun setOpacity(value: Int) {
        fillOpacity = value.coerceIn(0, 100)
    }

    override fun onDraw(canvas: Canvas) {
        // The circle sits centred in the window, and everything about it - ring, stroke, padding,
        // picture and badge - is measured from the size the slider asks for, so it shrinks as one.
        val diameter = circleSize.coerceIn(0f, minOf(width.toFloat(), height.toFloat()))
        val left = (width - diameter) / 2f
        val top = (height - diameter) / 2f
        val right = left + diameter
        val bottom = top + diameter

        ring.strokeWidth = (diameter * 0.035f).coerceIn(1.5f * density, 3f * density)
        val inset = ring.strokeWidth / 2f + density * 0.5f
        oval.set(left + inset, top + inset, right - inset, bottom - inset)

        // Only the bubble's own skin fades: the avatar and the badge stay readable.
        val alpha = (255f * fillOpacity / 100f).toInt().coerceIn(0, 255)
        fill.alpha = alpha
        ring.alpha = alpha
        placeholder.alpha = alpha
        // The picture fades too, otherwise a loaded avatar hides the skin and the slider does nothing.
        avatarPaint.alpha = alpha

        canvas.drawOval(oval, fill)

        clip.reset()
        clip.addOval(oval, Path.Direction.CW)
        canvas.save()
        canvas.clipPath(clip)
        val picture = avatar
        if (picture != null) {
            val source = Rect(0, 0, picture.width, picture.height)
            canvas.drawBitmap(picture, source, oval, avatarPaint)
        } else {
            val centreX = width / 2f
            canvas.drawCircle(centreX, height * 0.38f, width * 0.14f, placeholder)
            val shoulders = RectF(centreX - width * 0.25f, height * 0.60f, centreX + width * 0.25f, height * 0.95f)
            canvas.drawOval(shoulders, placeholder)
        }
        canvas.restore()

        canvas.drawOval(oval, ring)

        if (showBadge && unread > 0) {
            // Small enough to sit in the corner instead of eating the picture: a circle of about
            // a third of the bubble's width, a thin white ring, and a number at 10sp.
            val text = if (unread > 99) "99+" else unread.toString()
            badgeText.textSize = (diameter * 0.20f).coerceIn(9f * density, 12f * density)
            val badgeSize = diameter * 0.30f
            val pad = 3f * density
            val badgeWidth = maxOf(badgeSize, badgeText.measureText(text) + pad * 2f)
            val radius = badgeSize / 2f
            val badgeRight = right - 1f * density
            val badgeTop = top + 1f * density
            badgeRect.set(badgeRight - badgeWidth, badgeTop, badgeRight, badgeTop + badgeSize)

            canvas.drawRoundRect(badgeRect, radius, radius, badgeFill)
            canvas.drawRoundRect(badgeRect, radius, radius, badgeRing)

            val baseline = badgeRect.centerY() - (badgeText.descent() + badgeText.ascent()) / 2f
            canvas.drawText(text, badgeRect.centerX(), baseline, badgeText)
        }
    }
}

/** The panel: who the chat is with, the recent messages, and a field to reply in. */
internal class PanelView(
    context: Context,
    private val onSend: (String) -> Unit,
    private val onHide: () -> Unit,
    private val onClose: () -> Unit,
) : LinearLayout(context) {
    private val density = context.resources.displayMetrics.density
    private val title = TextView(context)
    private val face = AvatarView(context)
    private val list = LinearLayout(context)
    private val scroll = ScrollView(context)
    private val field = EditText(context)
    private val send = TextView(context)

    init {
        orientation = VERTICAL
        background = GlassBackground(density, 22f)
        setPadding((14 * density).toInt(), (12 * density).toInt(), (14 * density).toInt(), (12 * density).toInt())

        val header = LinearLayout(context)
        header.orientation = HORIZONTAL
        header.gravity = Gravity.CENTER_VERTICAL

        val faceSize = (36 * density).toInt()
        val faceParams = LayoutParams(faceSize, faceSize)
        faceParams.rightMargin = (10 * density).toInt()
        header.addView(face, faceParams)

        title.setTextColor(Color.WHITE)
        title.textSize = 16f
        title.typeface = Typeface.DEFAULT_BOLD
        title.maxLines = 1
        header.addView(title, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))

        val hide = TextView(context)
        hide.text = "Hide bubble"
        hide.setTextColor(0xCCFFFFFF.toInt())
        hide.textSize = 12f
        hide.setPadding((10 * density).toInt(), (8 * density).toInt(), (10 * density).toInt(), (8 * density).toInt())
        hide.background = GradientDrawable().apply {
            cornerRadius = 12f * density
            setColor(0x33FFFFFF)
        }
        hide.setOnClickListener { onHide() }
        header.addView(hide, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))

        val close = TextView(context)
        close.text = "\u2715"
        close.setTextColor(0xCCFFFFFF.toInt())
        close.textSize = 15f
        close.setPadding((12 * density).toInt(), (6 * density).toInt(), (6 * density).toInt(), (6 * density).toInt())
        close.setOnClickListener { onClose() }
        val closeParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
        closeParams.leftMargin = (8 * density).toInt()
        header.addView(close, closeParams)

        addView(header, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))

        list.orientation = VERTICAL
        scroll.addView(list)
        scroll.isFillViewport = true
        val scrollParams = LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f)
        scrollParams.topMargin = (8 * density).toInt()
        addView(scroll, scrollParams)

        val row = LinearLayout(context)
        row.orientation = HORIZONTAL
        row.gravity = Gravity.CENTER_VERTICAL

        field.hint = "Message"
        field.setTextColor(Color.WHITE)
        field.setHintTextColor(0xFFAAAAAA.toInt())
        field.textSize = 14f
        field.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        field.imeOptions = EditorInfo.IME_ACTION_SEND
        field.setBackgroundColor(0x00000000)
        field.setPadding((10 * density).toInt(), (10 * density).toInt(), (10 * density).toInt(), (10 * density).toInt())
        field.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEND) {
                submit()
                true
            } else {
                false
            }
        }
        row.addView(field, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))

        send.text = "Send"
        send.setTextColor(Color.WHITE)
        send.textSize = 14f
        send.typeface = Typeface.DEFAULT_BOLD
        send.setPadding((16 * density).toInt(), (10 * density).toInt(), (16 * density).toInt(), (10 * density).toInt())
        send.background = GradientDrawable().apply {
            cornerRadius = 16f * density
            setColor(0xFF5865F2.toInt())
        }
        send.setOnClickListener { submit() }
        row.addView(send, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))

        val rowParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
        rowParams.topMargin = (8 * density).toInt()
        addView(row, rowParams)
    }

    private fun submit() {
        val text = field.text?.toString()?.trim().orEmpty()
        if (text.isEmpty()) return
        field.setText("")
        onSend(text)
    }

    fun show(chat: ChatSnapshot?, avatar: Bitmap?) {
        title.text = chat?.channelName?.takeIf { it.isNotEmpty() } ?: "No chat yet"
        face.setPicture(avatar)
        list.removeAllViews()

        if (chat == null || chat.messages.isEmpty()) {
            val empty = TextView(context)
            empty.text = "No messages yet."
            empty.setTextColor(0xFFAAAAAA.toInt())
            empty.textSize = 13f
            list.addView(empty)
        } else {
            for (message in chat.messages) {
                val row = TextView(context)
                val name = if (message.mine) "You" else message.author
                row.text = "$name\n${message.text}"
                row.setTextColor(if (message.mine) 0xFFB5C4FF.toInt() else 0xFFE3E5E8.toInt())
                row.textSize = 13f
                row.setLineSpacing(2f * density, 1f)
                val params = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
                params.topMargin = (6 * density).toInt()
                list.addView(row, params)
            }
        }

        post { scroll.fullScroll(View.FOCUS_DOWN) }
    }
}

/**
 * The panel's skin: smoked glass, not a flat card.
 *
 * A dark scrim keeps the text readable over whatever app is behind it, a soft white gradient gives
 * the pane its body, and a bright top edge with a fading border gives it an edge, so it reads as a
 * sheet of glass even where the system will not blur what is behind the window.
 */
internal class GlassBackground(private val density: Float, private val radiusDp: Float) : Drawable() {
    private val scrim = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x8C101114.toInt() }
    private val body = Paint(Paint.ANTI_ALIAS_FLAG)
    private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1f * density
    }
    private val shine = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1.6f * density
    }
    private val rect = RectF()

    override fun draw(canvas: Canvas) {
        val width = bounds.width().toFloat()
        val height = bounds.height().toFloat()
        val radius = radiusDp * density
        val half = edge.strokeWidth / 2f
        rect.set(half, half, width - half, height - half)

        canvas.drawRoundRect(rect, radius, radius, scrim)

        body.shader = LinearGradient(
            0f, 0f, 0f, height,
            intArrayOf(0x33FFFFFF, 0x14FFFFFF, 0x0AFFFFFF),
            floatArrayOf(0f, 0.55f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawRoundRect(rect, radius, radius, body)
        body.shader = null

        edge.shader = LinearGradient(
            0f, 0f, 0f, height,
            intArrayOf(0x8CFFFFFF.toInt(), 0x1FFFFFFF),
            null,
            Shader.TileMode.CLAMP,
        )
        canvas.drawRoundRect(rect, radius, radius, edge)
        edge.shader = null

        shine.shader = LinearGradient(
            0f, 0f, width, 0f,
            intArrayOf(0x00FFFFFF, 0xAAFFFFFF.toInt(), 0x00FFFFFF),
            null,
            Shader.TileMode.CLAMP,
        )
        val y = rect.top + 1f * density
        canvas.drawLine(rect.left + radius * 0.6f, y, rect.right - radius * 0.6f, y, shine)
        shine.shader = null
    }

    override fun setAlpha(alpha: Int) {
        scrim.alpha = alpha
        body.alpha = alpha
        edge.alpha = alpha
        shine.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        scrim.colorFilter = colorFilter
        body.colorFilter = colorFilter
        edge.colorFilter = colorFilter
    }

    @Deprecated("Deprecated in Drawable")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}

/** The chat partner's picture, round, in the panel header. */
internal class AvatarView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { isFilterBitmap = true }
    private val fallback = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF5865F2.toInt() }
    private val fallbackMark = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        style = Paint.Style.STROKE
        strokeWidth = 2f * context.resources.displayMetrics.density
    }
    private val rect = RectF()
    private val clip = Path()
    private var picture: Bitmap? = null

    fun setPicture(bitmap: Bitmap?) {
        picture = bitmap
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val width = width.toFloat()
        val height = height.toFloat()
        rect.set(0f, 0f, width, height)
        canvas.drawOval(rect, fallback)

        clip.reset()
        clip.addOval(rect, Path.Direction.CW)
        canvas.save()
        canvas.clipPath(clip)
        val current = picture
        if (current != null) {
            val source = Rect(0, 0, current.width, current.height)
            canvas.drawBitmap(current, source, rect, paint)
        } else {
            canvas.drawCircle(width / 2f, height * 0.38f, width * 0.16f, fallbackMark)
            canvas.drawOval(RectF(width * 0.24f, height * 0.60f, width * 0.76f, height * 0.95f), fallbackMark)
        }
        canvas.restore()
    }
}
