@file:JvmName("ChatBubblesPlugin")

package com.z3em99.chatbubbles

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import app.valenced.plugins.PluginScope
import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeMethod
import java.io.File
import kotlin.math.abs

/**
 * Chat Bubbles, proof of concept.
 *
 * The whole point of this build is one question: can a Valenced plugin's native half put a window
 * on top of other apps? Everything else here is the smallest thing that answers it - one round
 * bubble added to the WindowManager with TYPE_APPLICATION_OVERLAY, draggable, torn down when the
 * plugin stops or the switch is turned off.
 *
 * It never throws into Discord. A missing "Display over other apps" grant, a refused addView, a
 * missing WindowManager: each one is logged and the app carries on.
 */

private const val TAG = "ChatBubbles"
private const val ID = "com.z3em99.chat-bubbles"
private const val BUBBLE_DP = 56f
private const val LOG_LIMIT = 200
private const val STATE_FILE = "state.txt"

val chatBubbles = plugin {
    start {
        Overlay.start(this)
        registerNativeMethod("$ID.state") { Overlay.snapshot() }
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
    }

    stop {
        Overlay.stop()
    }
}

internal object Overlay {
    private val lock = Any()
    private val lines = ArrayList<String>()
    private val main = Handler(Looper.getMainLooper())

    private var scope: PluginScope? = null
    private var appContext: Context? = null
    private var activity: Activity? = null
    private var manager: WindowManager? = null
    private var params: WindowManager.LayoutParams? = null
    private var bubble: View? = null
    private var enabled = false
    private var lastError: String? = null

    // ------------------------------------------------------------------ lifecycle

    fun start(pluginScope: PluginScope) {
        scope = pluginScope
        enabled = readEnabled(pluginScope)
        note("native half loaded (${pluginScope.manifest.id}, package ${pluginScope.appInfo.packageName})")
        note("saved switch: ${if (enabled) "on" else "off"}")

        pluginScope.withAppContext { context ->
            appContext = context.applicationContext
            note("app context ready (${context.packageName})")
        }

        pluginScope.withAppActivity { act ->
            activity = act
            note("activity ready (${act.javaClass.name})")
            if (enabled) addBubble(act)
        }
    }

    fun stop() {
        removeBubble("plugin stopped")
        note("native half stopped")
        scope = null
    }

    fun setEnabled(value: Boolean): Map<String, Any?> {
        enabled = value
        writeEnabled(value)
        note(if (value) "switch on" else "switch off")

        if (value) {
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
            removeBubble("switch off")
        }

        return snapshot()
    }

    // ------------------------------------------------------------------ the window

    private fun addBubble(act: Activity) {
        main.post {
            val context = appContext ?: act.applicationContext
            if (bubble != null) {
                note("bubble is already on screen")
                return@post
            }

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

            val size = (BUBBLE_DP * context.resources.displayMetrics.density).toInt()
            val layout = WindowManager.LayoutParams(
                size,
                size,
                overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT,
            )
            layout.gravity = Gravity.TOP or Gravity.START
            layout.x = 0
            layout.y = context.resources.displayMetrics.heightPixels / 3

            val view = BubbleView(context)
            installDrag(view, windowManager, layout)

            try {
                windowManager.addView(view, layout)
                manager = windowManager
                params = layout
                bubble = view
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

    private fun removeBubble(reason: String) {
        main.post {
            val view = bubble
            val windowManager = manager
            bubble = null
            params = null
            manager = null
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

    private fun installDrag(view: View, windowManager: WindowManager, layout: WindowManager.LayoutParams) {
        val slop = ViewConfiguration.get(view.context).scaledTouchSlop
        var startX = 0
        var startY = 0
        var downRawX = 0f
        var downRawY = 0f
        var dragged = false

        view.setOnTouchListener { touched, event ->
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
                        layout.x = startX + dx
                        layout.y = startY + dy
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
                    }
                    true
                }

                else -> false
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
            "window" to (bubble != null),
            "permission" to granted,
            "package" to (context?.packageName ?: ""),
            "type" to WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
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
            lines.add("$line")
            while (lines.size > LOG_LIMIT) lines.removeAt(0)
        }
        Log.i(TAG, line)
    }

    fun logText(): String = synchronized(lock) {
        if (lines.isEmpty()) "Chat Bubbles: nothing logged yet." else lines.joinToString("\n")
    }

    fun clearLog() {
        synchronized(lock) { lines.clear() }
        note("log cleared")
    }
}

/** The bubble itself: a round badge with a placeholder avatar drawn on it. */
internal class BubbleView(context: Context) : View(context) {
    private val density = context.resources.displayMetrics.density
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF5865F2.toInt() }
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        style = Paint.Style.STROKE
        strokeWidth = 2f * density
    }
    private val avatar = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFFFFFFF.toInt() }
    private val oval = RectF()
    private val clip = Path()

    init {
        setBackgroundColor(Color.TRANSPARENT)
        isClickable = true
    }

    override fun onDraw(canvas: Canvas) {
        val width = width.toFloat()
        val height = height.toFloat()
        val inset = ring.strokeWidth / 2f + density
        oval.set(inset, inset, width - inset, height - inset)

        canvas.drawOval(oval, fill)

        clip.reset()
        clip.addOval(oval, Path.Direction.CW)
        canvas.save()
        canvas.clipPath(clip)
        val centreX = width / 2f
        canvas.drawCircle(centreX, height * 0.38f, width * 0.14f, avatar)
        oval.set(centreX - width * 0.25f, height * 0.60f, centreX + width * 0.25f, height * 0.95f)
        canvas.drawOval(oval, avatar)
        canvas.restore()

        oval.set(inset, inset, width - inset, height - inset)
        canvas.drawOval(oval, ring)
    }
}
