@file:JvmName("StickerSizeTestPlugin")

package com.z3em99.stickersizetest

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.LinearGradient
import android.graphics.PixelFormat
import android.graphics.Shader
import android.graphics.drawable.BitmapDrawable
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
import android.text.Editable
import android.text.InputType
import android.text.Spannable
import android.text.Spanned
import android.text.SpannableStringBuilder
import android.text.TextWatcher
import android.text.style.ForegroundColorSpan
import android.text.style.ImageSpan
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import app.valenced.plugins.PluginScope
import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeMethod
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs
import kotlin.math.roundToInt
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

private const val TAG = "StickerSizeTest"
private const val ID = "com.z3em99.sticker-size-test"

/** How many methods the bridge carries, for the line that says the bridge is complete. */
private const val BRIDGE_METHODS = 25
private const val BUBBLE_DP = 56f
private const val MAX_BUBBLE_DP = 72f
private const val LOG_LIMIT = 200

/** The most the log may hold, in characters, and the most one line may be. */
private const val LOG_CHARS = 24_000
private const val LOG_LINE_CHARS = 400

/**
 * The picker's tile size, in dp: what the two sliders set, and the size the grid ships at.
 *
 * A tile is as tall as this and takes an equal share of the width, so the picture inside it grows
 * with the number; the default is the size the grid has always been drawn at, so a slider nobody
 * has touched changes nothing.
 */
private const val TILE_DEFAULT_DP = 34
private const val TILE_MIN_DP = 24
private const val TILE_MAX_DP = 64

/**
 * How long the picker's lists are reused before the script is asked again.
 *
 * The lists are the expensive part of this plugin - forty-five servers of emoji and stickers - so
 * they are built when the picker opens, kept here, and reused on every later open until they are
 * this old. Nothing about them runs on the chat poll.
 */
private const val PICKER_TTL_MS = 5 * 60_000L

/** What the grid keeps for each tab, after the script has sent everything it has. */
private const val PICKER_EMOJI_CAP = 2000
private const val PICKER_STICKER_CAP = 1000

/** What a picture request looks like coming from a browser, which is what the file hosts expect. */
private const val BROWSER_AGENT =
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36"

/** The host of a url, for a log line that does not print the whole link. */
private fun hostOf(url: String): String = try {
    java.net.URI(url).host ?: url
} catch (t: Throwable) {
    url
}

/** A whole response body, up to a limit, so it can be decoded from memory rather than off the wire. */
private fun readAll(stream: java.io.InputStream, limit: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(16 * 1024)
    var total = 0
    while (true) {
        val read = stream.read(buffer)
        if (read <= 0) break
        total += read
        if (total > limit) break
        out.write(buffer, 0, read)
    }
    return out.toByteArray()
}

/**
 * How long the native half waits for a word from the script before it closes the bubble.
 *
 * An OEM battery saver can freeze Discord's JS thread for minutes, and that is exactly when the
 * bubble is the only thing on screen: twenty seconds was too eager and took it away in the case
 * this plugin exists for.
 */
private const val SCRIPT_SILENCE_MS = 90_000L

/**
 * A bridge method that cannot take the client down.
 *
 * The host calls these on React Native's own message thread, where a throw out of a Kotlin method
 * arrives as a native crash rather than a rejected promise - which is what a crash inside the
 * client's hooker looks like from here. Every handler goes through this: a throw becomes one line in
 * the log, naming the method and the exception, and the call answers null.
 */
private fun safe(name: String, run: (List<Any?>) -> Any?): (List<Any?>) -> Any? = { args ->
    try {
        run(args)
    } catch (error: Throwable) {
        try {
            Overlay.note("native $name threw ${error.javaClass.simpleName}: ${error.message}")
        } catch (ignored: Throwable) {
            // A log line is never worth a second throw.
        }
        null
    }
}

val stickerSizeTest = plugin {
    start {
        // The bridge first, the overlay after: every one of these has to be on the bridge before the
        // script can call it. When the script's first call arrived before its method was registered,
        // the client's own hooker answered with "Native bridge method not registered" - an Error
        // thrown on React Native's message thread, which is a crash, not a refused promise.
        registerNativeMethod("$ID.state", safe("state") { args -> Overlay.snapshot() })
        registerNativeMethod("$ID.setEnabled", safe("setEnabled") { args -> Overlay.setEnabled(args.firstOrNull() == true) })
        registerNativeMethod("$ID.showBubble", safe("showBubble") { args -> Overlay.showBubble() })
        registerNativeMethod("$ID.openColorWheel", safe("openColorWheel") { args ->
            Overlay.openColorWheel(
                args.getOrNull(0) as? String,
                args.getOrNull(1) as? String,
                (args.getOrNull(2) as? Number)?.toInt() ?: 50,
            )
            null
        })
        registerNativeMethod("$ID.takeColor", safe("takeColor") { args -> Overlay.takeColor() })
        // Whether the wheel is still on screen, so the settings page stops waiting after a cancel
        // without being handed a colour it did not pick.
        registerNativeMethod("$ID.colorWheelOpen", safe("colorWheelOpen") { args -> Overlay.colorWheelOpen() })
        // Where the slider was left when the last colour was taken, so a colour reopens at its own
        // brightness instead of at the default.
        registerNativeMethod("$ID.takeColorDarkness", safe("takeColorDarkness") { args -> Overlay.takeColorDarkness() })
        registerNativeMethod("$ID.permissionReport", safe("permissionReport") { args -> Overlay.permissionReport() })
        registerNativeMethod("$ID.openOverlaySettings", safe("openOverlaySettings") { args ->
            Overlay.openOverlaySettings()
            null
        })
        registerNativeMethod("$ID.log", safe("log") { args -> Overlay.logText() })
        registerNativeMethod("$ID.clearLog", safe("clearLog") { args ->
            Overlay.clearLog()
            null
        })
        registerNativeMethod("$ID.permission", safe("permission") { args -> Overlay.permissionOnly() })
        registerNativeMethod("$ID.pushChat", safe("pushChat") { args -> Overlay.pushChat(args.firstOrNull() as? String) })
        registerNativeMethod("$ID.takeSend", safe("takeSend") { args -> Overlay.takePendingSend() })

        // A picker tap, as a record: the link to send, the emoji markup, and the sticker id when a
        // sticker was tapped. The script tries the real send first when the setting asks for it.
        registerNativeMethod("$ID.takeExpression", safe("takeExpression") { args -> Overlay.takePendingExpression() })
        registerNativeMethod("$ID.setOptions", safe("setOptions") { args -> Overlay.setOptions(args.firstOrNull() as? String) })
        registerNativeMethod("$ID.takeHideRequest", safe("takeHideRequest") { args -> Overlay.takeHideRequest() })
        registerNativeMethod("$ID.setDms", safe("setDms") { args -> Overlay.setDms(args.firstOrNull() as? String) })
        registerNativeMethod("$ID.takePickedChannel", safe("takePickedChannel") { args -> Overlay.takePickedChannel() })
        registerNativeMethod("$ID.setPanelNote", safe("setPanelNote") { args ->
            Overlay.setPanelNote(args.firstOrNull() as? String)
            null
        })
        registerNativeMethod("$ID.restoreDraft", safe("restoreDraft") { args ->
            Overlay.restoreDraft(args.firstOrNull() as? String)
            null
        })
        registerNativeMethod("$ID.setAppState", safe("setAppState") { args ->
            Overlay.setAppState(args.firstOrNull() as? String)
            null
        })
        registerNativeMethod("$ID.setSendAvailable", safe("setSendAvailable") { args ->
            Overlay.setSendAvailable(args.firstOrNull() == true)
            null
        })
        registerNativeMethod("$ID.setSettingsOpen", safe("setSettingsOpen") { args ->
            Overlay.setSettingsOpen(args.firstOrNull() == true)
            null
        })
        registerNativeMethod("$ID.closePanel", safe("closePanel") { args ->
            Overlay.closePanel("closed by the script")
            null
        })

        // Everything is on the bridge now, so the script can reach it whatever happens next.
        Overlay.note("bridge ready: $BRIDGE_METHODS methods registered under $ID")
        try {
            Overlay.start(this)
        } catch (error: Throwable) {
            // A native half that fails to start must still answer the script: it says so, and the
            // methods above keep answering with whatever state there is.
            Overlay.note("native start failed: ${error.javaClass.simpleName}: ${error.message}")
        }
    }

    stop {
        Overlay.stop()
    }
}

private val MENTION = Regex("@[\\w.\\-]+")

/** A custom emoji as Discord writes it in a message: <:name:id>, or <a:name:id> when animated. */
private val EMOJI_TOKEN = Regex("<a?:([A-Za-z0-9_~]+):(\\d{5,})>")

/**
 * An emoji written the way a picked one is written in the field: a markdown link to its picture.
 *
 * The picker puts an emoji into the field in this shape, because it is the shape that reaches
 * Discord as a working emoji; the field draws the picture over it so it reads as an emoji and not as
 * a line of markup.
 */
private val EMOJI_LINK = Regex(
	"\\[[^\\]]*\\]\\((https?://(?:cdn\\.discordapp\\.com|media\\.discordapp\\.net)/emojis/(\\d{5,})\\.(webp|png|gif)[^)]*)\\)",
)

/** The picture a custom emoji token stands for. */
private fun emojiTokenUrl(token: String, id: String): String =
    "https://cdn.discordapp.com/emojis/$id.${if (token.startsWith("<a:")) "gif" else "png"}?size=44"

/** One row of the panel's conversation list. */
internal data class DmRow(
    val id: String,
    val name: String,
    val avatarUrl: String,
    val unread: Int,
)

internal data class ChatMessage(
    val author: String,
    val avatarUrl: String = "",
    val text: String,
    val mine: Boolean,
    val system: Boolean = false,
    val images: List<String> = emptyList(),
    val emojis: List<String> = emptyList(),
)

internal data class ChatSnapshot(
    val channelId: String,
    val channelName: String,
    val avatarUrl: String,
    val myAvatarUrl: String = "",
    val memberAvatars: List<String> = emptyList(),
    val newest: String = "",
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

    /** One ask for the activity at a time, so a permission screen that never opens cannot loop. */
    private var permissionRetry = false
    private var bubbleWindow: WindowManager? = null
    private var bubbleParams: WindowManager.LayoutParams? = null
    private var bubbleView: BubbleView? = null
    private var panelWindow: WindowManager? = null
    private var panelParams: WindowManager.LayoutParams? = null
    private var panelView: PanelView? = null

    private var enabled = false
    private var lastError: String? = null
    @Volatile
    private var chat: ChatSnapshot? = null
    private var avatar: Bitmap? = null
    private var myAvatar: Bitmap? = null
    private var myAvatarFor: String = ""
    private var avatarChannel: String = ""
    private var groupFor: String = ""
    private val avatarCache = HashMap<String, Bitmap>()
    private var senderLoading = ""
    private var avatarFor: String = ""
    private var pendingSend: String? = null

    /** A picker tap waiting for the script: {link, real, sticker}. */
    private var pendingExpression: String? = null
    private var panelOpen = false
    private var pickerEmojis: List<Expression> = emptyList()
    private var pickerStickers: List<Expression> = emptyList()
    private var pickerGuilds: List<Guild> = emptyList()
    private var pickerRequest = 0
    private var pickerTabWanted = "emojis"
    private var pickerEmojisAt = 0L
    private var pickerStickersAt = 0L
    private var pickerLoading = false
    private var sizeDp = BUBBLE_DP

    /** The picker's tile sizes, in dp, as the two sliders set them. */
    private var stickerTileDp = TILE_DEFAULT_DP
    private var emojiTileDp = TILE_DEFAULT_DP
    private var badge = true
    private var hideRequested = false
    private var inForeground = false
    private var muted = false
    private var hideUntilMessage = true
    private var autoHideInDiscord = false
    private var hideWasPermanent = false
    private var settingsOpen = false
    private var lastAppState = ""
    private var opacity = 100
    private var onlyUnread = false
    private var panelStyle = PanelStyle()
    private var panelPicture: Bitmap? = null
    private var pictureSource: Bitmap? = null
    private var pictureFor = ""
    private var pictureBlur = -1f
    private var ringOn = true
    private var ringColor = 0xFFFFFFFF.toInt()
    private var ringAlpha = 100
    private var sendAvailable = true
    private var rememberPanel = false
    private var savedPanelX = Int.MIN_VALUE
    private var savedPanelY = Int.MIN_VALUE

    /**
     * Where the bubble was left, as a fraction of the room it has to move in, so a rotation or a
     * screen of another size keeps the same relative place. NaN until one is read.
     */
    private var savedBubbleX = Float.NaN
    private var savedBubbleY = Float.NaN
    private var bubbleWanted = false
    private var confirmView: View? = null
    private var wheelView: View? = null
    private var wheelWindow: WindowManager? = null
    private var pendingColor: String? = null
    /** Where the slider was left the last time a colour was taken, so the wheel reopens there. */
    private var lastColorDarkness: Int? = null
    private var confirmWindow: WindowManager? = null
    private var lastLookLog = 0L
    private var lastChatSignature = ""
    private var lastJsonStamp = 0L
    /** What the last cost line reported, so the next one can say what changed since. */
    private var pushCount = 0
    private var pushTotalMs = 0L
    private var pushMaxMs = 0L
    private var pushSkipped = 0
    private var costAt = 0L
    private val chatReader = java.util.concurrent.Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "sticker-chat-reader").apply { isDaemon = true }
    }
    private var lastNewest = ""

    // The script pings on every poll. Silence means Discord is gone, and a bubble that can never
    // update again is worse than no bubble, so it closes itself and comes back with the script.
    private val dms = ArrayList<DmRow>()
    private var dmListWindow: WindowManager? = null
    private var dmListView: View? = null
    private var pendingPick = ""

    private var panelNote = ""

    // The X the bubble is dragged down to, and whether it is under the finger right now.
    private var dismissWindow: WindowManager? = null
    private var dismissView: DismissTarget? = null
    private var overDismiss = false
    private var dismissCx = 0f
    private var dismissCy = 0f

    // Where the bubble sat before the panel opened, so it can go back when the panel closes.
    private var parkX = Int.MIN_VALUE
    private var parkY = Int.MIN_VALUE
    private var lastScriptPing = 0L
    private var scriptGone = false
    private var watchdog: Runnable? = null

    // ------------------------------------------------------------------ lifecycle

    fun start(pluginScope: PluginScope) {
        scope = pluginScope
        // The switch lives in the script's own settings and nowhere else. This half keeps the value
        // the script last gave it and writes nothing of its own: the copy on disk used to disagree
        // with the settings page ("saved switch: off, stored switch: true") with nothing to settle it.
        enabled = false
        note("native half loaded (${pluginScope.manifest.id}, package ${pluginScope.appInfo.packageName})")
        note("switch: waiting for the script, which holds it")

        startWatchdog()
        readPanelPosition()
        readBubblePosition()
        pluginScope.withAppContext { context ->
            appContext = context.applicationContext
            note("app context ready (${context.packageName})")
            note("front app: waiting for Discord's own app state from the script (nothing else decides it)")
            try {
                probeReplyReceivers(context)
            } catch (error: Throwable) {
                note("reading the reply receivers failed: ${error.javaClass.simpleName}")
            }
        }

        pluginScope.withAppActivity { act ->
            activity = act
            note("activity ready (${act.javaClass.name})")
            if (enabled) addBubble(act)
        }
    }

    /**
     * The bubble's liveness check: the script talks to the native half on every poll, so a long
     * silence means the app it belongs to is gone. The bubble closes and returns with the script.
     */
    private fun startWatchdog() {
        stopWatchdog()
        val tick = object : Runnable {
            override fun run() {
                if (lastScriptPing > 0 && System.currentTimeMillis() - lastScriptPing > SCRIPT_SILENCE_MS) {
                    if (!scriptGone) {
                        scriptGone = true
                        note("the script went away; the bubble is closing")
                        closePanel("the script went away")
                        removeBubble("the script went away")
                    }
                }
                val now = System.currentTimeMillis()
                if (costAt == 0L) costAt = now
                if (now - costAt >= 30_000) {
                    costAt = now
                    note(costLine())
                }
                main.postDelayed(this, 5000)
            }
        }
        watchdog = tick
        main.postDelayed(tick, 5000)
    }

    /**
     * One line every half minute saying what this plugin is costing the phone: the pushes it read
     * and how long they took, the animations it is running, and the pictures it decoded. It is the
     * only way a report of "the phone is heavy" can be pinned to something in a build with no
     * device to measure on.
     */
    private fun costLine(): String {
        val pushes = pushCount
        val average = if (pushes > 0) pushTotalMs / pushes else 0L
        val line =
            "cost: ${pushes} push(es) read (avg ${average}ms, max ${pushMaxMs}ms), " +
                "${pushSkipped} skipped as repeats, ${Motions.moving} animation(s) moving, " +
                "${Motions.tilesMoving} tile(s) moving, ${Motions.tookDecodes()} picture(s) decoded, " +
                "panel ${if (panelOpen) "open" else "closed"}"
        pushCount = 0
        pushTotalMs = 0L
        pushMaxMs = 0L
        pushSkipped = 0
        return line
    }

    private fun stopWatchdog() {
        watchdog?.let { main.removeCallbacks(it) }
        watchdog = null
    }

    fun stop() {
        stopWatchdog()
        closeConfirm()
        closeColorWheel()
        closeDismissTarget()
        closePanel("plugin stopped")
        removeBubble("plugin stopped")
        note("native half stopped")
        scope = null
    }

    fun setEnabled(value: Boolean): Map<String, Any?> {
        if (scope == null) {
            // Said out loud rather than swallowed: without a scope there is nothing to add a bubble to.
            note("switch: the native half has no scope yet, so the bubble cannot be shown")
        }
        enabled = value
        note(if (value) "switch on" else "switch off")

        if (!value) closePanel("switch off")
        updateVisibility()

        return snapshot()
    }

    /**
     * The picker has opened: ask the script for its lists if what is held is empty or stale.
     *
     * The script reads this number out of the state it already asks for every few seconds, so the
     * ask costs nothing extra on the bridge, and the lists themselves are built only when a picker
     * actually opens.
     */
    fun requestPicker(tab: String) {
        val wanted = if (tab == "stickers") "stickers" else "emojis"
        pickerTabWanted = wanted
        val held = if (wanted == "stickers") pickerStickers else pickerEmojis
        val builtAt = if (wanted == "stickers") pickerStickersAt else pickerEmojisAt
        val stale = builtAt == 0L || System.currentTimeMillis() - builtAt > PICKER_TTL_MS
        if (held.isNotEmpty() && !stale) return
        pickerRequest += 1
        note("the picker asked the script for its $wanted (request $pickerRequest)")
    }

    // ------------------------------------------------------------------ chat data from the script

    fun pushChat(json: String?): Map<String, Any?> {
        if (json == null || json.isEmpty()) return snapshot()

        lastScriptPing = System.currentTimeMillis()
        // The very same payload as last time is not read again. The script already holds its own
        // pushes back, but a repeat costs nothing to notice and everything to skip.
        val stamp = json.length.toLong() * 31 + json.hashCode()
        if (stamp == lastJsonStamp) {
            pushSkipped += 1
            return snapshot()
        }
        lastJsonStamp = stamp
        if (scriptGone) {
            scriptGone = false
            note("the script is back; the bubble can show again")
            main.post { updateVisibility() }
        }

        // The picker's lists arrive on a push of their own, so the panel can fill the picker
        // without the chat being touched or the rows being rebuilt.
        val pickerOnly = try {
            JSONObject(json).optBoolean("pickerOnly", false)
        } catch (t: Throwable) {
            false
        }
        if (pickerOnly) {
            val root = try {
                JSONObject(json)
            } catch (t: Throwable) {
                note("could not read the picker's lists: ${t.javaClass.simpleName}")
                return snapshot()
            }
            val stickers = root.optString("tab", "emojis") == "stickers"
            if (root.optBoolean("replace", false)) {
                // The first batch of a list: what was held for this tab goes, and the servers come
                // with it.
                if (stickers) pickerStickers = emptyList() else pickerEmojis = emptyList()
                val guilds = guildsOf(root.optJSONArray("guilds"))
                if (guilds.isNotEmpty()) pickerGuilds = guilds
                pickerLoading = true
            }
            val incoming = expressionsOf(root.optJSONArray("items"), stickers)
            if (stickers) {
                pickerStickers = (pickerStickers + incoming).take(PICKER_STICKER_CAP)
                pickerStickersAt = System.currentTimeMillis()
            } else {
                pickerEmojis = (pickerEmojis + incoming).take(PICKER_EMOJI_CAP)
                pickerEmojisAt = System.currentTimeMillis()
            }
            if (root.optBoolean("done", false)) {
                pickerLoading = false
                note(
                    "the picker has ${pickerEmojis.size} emoji and ${pickerStickers.size} stickers " +
                        "from ${pickerGuilds.size} servers",
                )
            }
            val emojis = pickerEmojis
            val stickersHeld = pickerStickers
            val guildsHeld = pickerGuilds
            val loading = pickerLoading
            main.post { panelView?.setExpressions(emojis, stickersHeld, guildsHeld, loading) }
            return snapshot()
        }

        // Reading a hundred messages out of JSON is the expensive half of a push, and it used to
        // happen on the thread the client called us on - Discord's own. It happens here instead, on
        // one background thread, in the order the pushes arrived, and only the last step is posted
        // back to the main thread.
        val startedPush = System.currentTimeMillis()
        chatReader.execute {
            try {
                readPush(json, startedPush)
            } catch (t: Throwable) {
                note("could not read the chat from the script: ${t.javaClass.simpleName}: ${t.message}")
            }
        }
        return snapshot()
    }

    /** The chat half of a push, off the client's thread. */
    private fun readPush(json: String, startedPush: Long) {
        val parsed = parse(json)

        val previous = chat
        chat = parsed
        if (previous?.channelId != parsed.channelId) {
            note("chat updated: ${parsed.messages.size} messages")
        }

        loadAvatar(parsed.avatarUrl, parsed.channelId)
        loadMyAvatar(parsed.myAvatarUrl)
        loadSenderAvatars(parsed.messages)
        if (parsed.avatarUrl.isEmpty() && parsed.memberAvatars.isNotEmpty()) {
            loadGroupAvatar(parsed.memberAvatars)
        }

        // A message is what the Hide button promises to wait for, so the newest message changing is
        // the signal; the unread count alone missed it whenever the count was already where it was.
        val arrived = parsed.newest.isNotEmpty() && parsed.newest != lastNewest
        if (parsed.newest.isNotEmpty()) lastNewest = parsed.newest
        if (muted && (arrived || parsed.unread > 0)) {
            muted = false
            note("the bubble came back on a new message")
        }

        // The whole conversation can be a hundred rows now, so the list is only rebuilt when it
        // really changed; the poll runs every few seconds and most of those change nothing.
        val signature = parsed.channelId + "|" + parsed.messages.joinToString("\u0001") { message ->
            "${if (message.mine) 1 else 0}:${message.author}:${message.text}"
        }
        val changed = signature != lastChatSignature
        lastChatSignature = signature

        val took = System.currentTimeMillis() - startedPush
        pushCount += 1
        pushTotalMs += took
        if (took > pushMaxMs) pushMaxMs = took
        main.post {
            bubbleView?.setLabel(parsed.channelName)
            bubbleView?.setUnread(parsed.unread)
            bubbleView?.invalidate()
            if (panelOpen && changed) panelView?.show(parsed, avatar, myAvatar)
            panelView?.setExpressions(pickerEmojis, pickerStickers, pickerGuilds, pickerLoading)
            updateVisibility()
        }
    }

    /** The conversations the panel's list offers, newest activity first. */
    fun setDms(json: String?): Map<String, Any?> {
        if (json == null || json.isEmpty()) return snapshot()
        try {
            val array = JSONArray(json)
            dms.clear()
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id", "")
                if (id.isEmpty()) continue
                dms.add(
                    DmRow(
                        id = id,
                        name = item.optString("name", "Direct message"),
                        avatarUrl = item.optString("avatarUrl", ""),
                        unread = item.optInt("unread", 0),
                    ),
                )
            }
        } catch (t: Throwable) {
            note("the DM list could not be read: ${t.javaClass.simpleName}: ${t.message}")
        }
        return snapshot()
    }

    /** The conversation he picked from the list, taken once by the script. */
    fun takePickedChannel(): String? {
        val picked = pendingPick
        pendingPick = ""
        return picked.ifEmpty { null }
    }

    /** Puts a reply back where it was typed, when no send shape took it. */
    fun restoreDraft(text: String?) {
        val draft = text?.takeIf { it.isNotEmpty() } ?: return
        note("the reply went back in the field")
        main.post { panelView?.restoreDraft(draft) }
    }

    /** A line for the panel to show under its field: why a message did not go, for instance. */
    fun setPanelNote(text: String?) {
        panelNote = text?.takeIf { it.isNotEmpty() } ?: ""
        if (panelNote.isNotEmpty()) note(panelNote)
        main.post { panelView?.setNote(panelNote) }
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
            if (root.has("stickerSize") || root.has("emojiSize")) {
                val wantedSticker = root.optInt("stickerSize", stickerTileDp).coerceIn(TILE_MIN_DP, TILE_MAX_DP)
                val wantedEmoji = root.optInt("emojiSize", emojiTileDp).coerceIn(TILE_MIN_DP, TILE_MAX_DP)
                if (wantedSticker != stickerTileDp || wantedEmoji != emojiTileDp) {
                    stickerTileDp = wantedSticker
                    emojiTileDp = wantedEmoji
                    note("picker tile sizes: stickers ${stickerTileDp}dp, emojis ${emojiTileDp}dp")
                    main.post { panelView?.setTileSizes(stickerTileDp, emojiTileDp) }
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
            if (root.has("autoHideInDiscord")) {
                autoHideInDiscord = root.optBoolean("autoHideInDiscord", autoHideInDiscord)
                note(
                    if (autoHideInDiscord) {
                        "the bubble hides while Discord is open"
                    } else {
                        "the bubble stays up inside Discord too"
                    },
                )
            }
            if (root.has("style")) {
                val next = parsePanelStyle(root.optJSONObject("style"), panelStyle)
                if (next != panelStyle) {
                    panelStyle = next
                    if (System.currentTimeMillis() - lastLookLog > 1500) {
                        lastLookLog = System.currentTimeMillis()
                        note("panel look updated")
                    }
                    if (next.imageUrl != pictureFor) {
                        loadPicture(next.imageUrl)
                    } else if (next.blur != pictureBlur) {
                        val source = pictureSource
                        if (source != null) {
                            pictureBlur = next.blur
                            val soft = soften(source, next.blur)
                            panelPicture = soft
                            main.post { panelView?.setPicture(soft) }
                        }
                    }
                    main.post {
                        panelView?.applyStyle(panelStyle)
                        panelView?.setPicture(panelPicture)
                        resizePanelWindow()
                    }
                }
            }
            if (root.has("ringOn")) {
                val wanted = root.optBoolean("ringOn", ringOn)
                if (wanted != ringOn) {
                    ringOn = wanted
                    note("ring ${if (ringOn) "on" else "off"}")
                    main.post { applyRing() }
                }
            }
            if (root.has("rememberPanel")) {
                val wanted = root.optBoolean("rememberPanel", rememberPanel)
                if (wanted != rememberPanel) {
                    rememberPanel = wanted
                    note(if (rememberPanel) "the panel remembers where it is put" else "the panel opens beside the bubble")
                }
            }
            if (root.has("ringAlpha")) {
                val wanted = root.optInt("ringAlpha", ringAlpha).coerceIn(0, 100)
                if (wanted != ringAlpha) {
                    ringAlpha = wanted
                    note("ring strength set to $ringAlpha")
                    main.post { applyRing() }
                }
            }
            if (root.has("ringColor")) {
                val wanted = colorOf(root.opt("ringColor"), ringColor)
                if (wanted != ringColor) {
                    ringColor = wanted
                    note("ring colour changed")
                    main.post { applyRing() }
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

    fun takePendingExpression(): String? {
        val picked = pendingExpression
        pendingExpression = null
        if (picked != null) note("the script took a picked expression")
        return picked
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
                    avatarUrl = item.optString("avatarUrl", ""),
                    text = item.optString("text", ""),
                    mine = item.optBoolean("mine", false),
                    system = item.optBoolean("system", false),
                    images = stringsOf(item.optJSONArray("images")),
                    emojis = stringsOf(item.optJSONArray("emojis")),
                ),
            )
        }
        return ChatSnapshot(
            channelId = root.optString("channelId", ""),
            channelName = root.optString("channelName", ""),
            avatarUrl = root.optString("avatarUrl", ""),
            myAvatarUrl = root.optString("myAvatarUrl", ""),
            memberAvatars = stringsOf(root.optJSONArray("memberAvatars")),
            newest = root.optString("newest", ""),
            unread = root.optInt("unread", 0),
            messages = messages,
        )
    }


    /** His own picture, downloaded once per URL, off the main thread. */
    private fun loadMyAvatar(url: String) {
        if (url.isEmpty()) {
            note("his picture: no url from the script; keeping the one on screen")
            return
        }
        val cached = avatarCache[url]
        if (cached != null) {
            if (cached !== myAvatar) {
                myAvatar = cached
                main.post { if (panelOpen) panelView?.show(chat, avatar, cached) }
            }
            myAvatarFor = url
            return
        }
        if (url == myAvatarFor) return
        myAvatarFor = url
        Thread {
            val bitmap = download(url)
            if (bitmap == null) {
                note("his picture did not download ($url)")
                return@Thread
            }
            remember(url, bitmap)
            note("his picture loaded (${bitmap.width}x${bitmap.height})")
            main.post {
                myAvatar = bitmap
                if (panelOpen) panelView?.show(chat, avatar, myAvatar)
            }
        }.start()
    }

    /**
     * A group with no icon of its own: Discord draws one from the members' pictures, so this does
     * the same, a two-by-two grid of their avatars in one bitmap.
     */
    private fun loadGroupAvatar(urls: List<String>) {
        val key = urls.joinToString("|")
        if (key.isEmpty() || key == groupFor) return
        groupFor = key
        Thread {
            val pictures = urls.take(4).mapNotNull { download(it) }
            if (pictures.isEmpty()) {
                note("the group pictures did not download")
                return@Thread
            }
            val side = 128
            val made = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(made)
            val columns = if (pictures.size == 1) 1 else 2
            val cell = side / columns
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            paint.isFilterBitmap = true
            pictures.forEachIndexed { index, bitmap ->
                val left = (index % columns) * cell
                val top = (index / columns) * cell
                canvas.drawBitmap(
                    bitmap,
                    Rect(0, 0, bitmap.width, bitmap.height),
                    Rect(left, top, left + cell, top + cell),
                    paint,
                )
            }
            avatar = made
            remember(key, made)
            note("group icon composed from ${pictures.size} pictures")
            main.post {
                bubbleView?.setAvatar(made)
                bubbleView?.invalidate()
                if (panelOpen) chat?.let { current -> panelView?.show(current, made, myAvatar) }
            }
        }.start()
    }

    /**
     * Pictures are kept by url, so a rebuild after a send or a style change draws the bitmap that is
     * already in hand. Nothing here ever blanks a picture: an empty url leaves the last one alone,
     * which is what keeps the avatar on screen when Discord is in the background and a fresh
     * download would fail.
     */
    private fun remember(url: String, bitmap: Bitmap) {
        if (avatarCache.size > 12) avatarCache.clear()
        avatarCache[url] = bitmap
    }

    /**
     * The picture beside each message is that sender's own, not the chat's: in a group the header
     * stands for the group while every row shows who actually said it.
     */
    private fun loadSenderAvatars(messages: List<ChatMessage>) {
        val wanted = LinkedHashSet<String>()
        for (message in messages) {
            if (message.mine) continue
            val url = message.avatarUrl
            if (url.isEmpty() || avatarCache.containsKey(url) || url == senderLoading) continue
            wanted.add(url)
            if (wanted.size >= 8) break
        }
        if (wanted.isEmpty()) return
        senderLoading = wanted.first()
        Thread {
            for (url in wanted) {
                val bitmap = download(url) ?: continue
                remember(url, bitmap)
                main.post {
                    if (panelOpen) chat?.let { current -> panelView?.show(current, avatar, myAvatar) }
                }
            }
            senderLoading = ""
        }.start()
    }

    /**
     * Downloads the avatar once per URL, off the main thread.
     *
     * The chat id comes with it: when the bubble moves to another conversation the old face is
     * cleared first, because a bitmap left over from the previous chat under the new chat's name is
     * worse than initials for a moment. A download that fails resets the guard, so the next push
     * tries again instead of leaving the placeholder up for good.
     */
    private fun loadAvatar(url: String, channel: String) {
        if (channel.isNotEmpty() && channel != avatarChannel) {
            avatarChannel = channel
            val cached = if (url.isEmpty()) null else avatarCache[url]
            if (cached == null) {
                avatar = null
                avatarFor = ""
                main.post {
                    bubbleView?.setAvatar(null)
                    bubbleView?.invalidate()
                }
            }
        }
        if (url.isEmpty()) {
            note("their picture: no url from the script; keeping the one on screen")
            return
        }
        groupFor = ""
        val cached = avatarCache[url]
        if (cached != null) {
            if (cached !== avatar) {
                avatar = cached
                main.post {
                    bubbleView?.setAvatar(cached)
                    bubbleView?.invalidate()
                    if (panelOpen) chat?.let { current -> panelView?.show(current, cached, myAvatar) }
                }
            }
            avatarFor = url
            return
        }
        if (url == avatarFor) return
        avatarFor = url
        Thread {
            var bitmap = download(url)
            if (bitmap == null && url.contains(".gif") && url.contains("cdn.discordapp.com")) {
                // An animated avatar is a gif; when the cdn will not give it up, the still one is
                // better than no picture at all. Only the cdn is rewritten: a picture he set from an
                // outside link is used exactly as it is, extension and all.
                bitmap = download(url.replace(".gif", ".png"))
            }
            if (bitmap == null) {
                // The guard is dropped so the next push asks again, instead of this url being treated
                // as already tried for the rest of the session.
                avatarFor = ""
                note("their picture did not download ($url); it will be asked for again")
                return@Thread
            }
            remember(url, bitmap)
            avatar = bitmap
            note("their picture loaded (${bitmap.width}x${bitmap.height})")
            main.post {
                bubbleView?.setAvatar(bitmap)
                bubbleView?.invalidate()
                if (panelOpen) chat?.let { current -> panelView?.show(current, bitmap, myAvatar) }
            }
        }.start()
    }

    /** The panel's background picture, fetched once per link and softened before it is drawn. */
    private fun loadPicture(url: String) {
        pictureFor = url
        if (url.isEmpty()) {
            panelPicture = null
            pictureSource = null
            main.post { panelView?.setPicture(null) }
            return
        }
        Thread {
            val bitmap = download(url)
            if (bitmap == null) {
                note("the background picture did not download")
                return@Thread
            }
            pictureSource = bitmap
            pictureBlur = panelStyle.blur
            val soft = soften(bitmap, panelStyle.blur)
            panelPicture = soft
            note("background picture loaded (${soft.width}x${soft.height})")
            main.post { panelView?.setPicture(soft) }
        }.start()
    }

    /**
     * Blur without a blur library: shrink the picture hard, then let the panel stretch it back up
     * with filtering on. The bigger the blur setting, the smaller the copy that is kept.
     */
    private fun soften(source: Bitmap, blur: Float): Bitmap {
        if (blur <= 0f) return source
        val factor = (1f + blur / 3f).coerceIn(1f, 24f)
        val width = (source.width / factor).toInt().coerceAtLeast(8)
        val height = (source.height / factor).toInt().coerceAtLeast(8)
        return Bitmap.createScaledBitmap(source, width, height, true)
    }

    /**
     * One picture from the network.
     *
     * His build hit "unexpected end of stream" on a link that was right, and one dropped byte left
     * the bubble with initials. A picture is small, so it is asked for up to three times with a
     * short backoff before the caller falls back. Every caller already runs this on its own thread,
     * so the waits never touch the panel.
     */
    private fun download(url: String): Bitmap? {
        var last: Throwable? = null
        for (attempt in 1..3) {
            try {
                val connection = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 8000
                    // A 385KB gif on a phone connection is not an eight second download; the read
                    // timeout is what cut one short on his build.
                    readTimeout = 15000
                    instanceFollowRedirects = true
                    setRequestProperty("Accept", "image/*")
                    // A file host answers a bare Java client with a body it will not finish, and an
                    // animated gif is exactly the case that showed up: a browser-shaped request gets
                    // the whole picture, and no compressed transfer to cut short.
                    setRequestProperty("User-Agent", BROWSER_AGENT)
                    setRequestProperty("Accept-Encoding", "identity")
                }
                val bitmap = try {
                    val code = connection.responseCode
                    if (code !in 200..299) {
                        last = java.io.IOException("the picture answered HTTP $code")
                        note("picture ${hostOf(url)} answered HTTP $code")
                        null
                    } else {
                        // The bytes are read into memory first and decoded from there. Decoding
                        // straight off the socket is what threw "unexpected end of stream" on a link
                        // that was fine: the stream closes as Skia is still reading it.
                        val bytes = connection.inputStream.use { readAll(it, 8 * 1024 * 1024) }
                        if (bytes.isEmpty()) {
                            last = java.io.IOException("the picture came back empty")
                            null
                        } else {
                            BitmapFactory.decodeByteArray(bytes, 0, bytes.size).also { decoded ->
                                if (decoded == null) {
                                    last = java.io.IOException("the picture decoded to nothing (${bytes.size} bytes)")
                                }
                            }
                        }
                    }
                } finally {
                    connection.disconnect()
                }
                if (bitmap != null) {
                    if (attempt > 1) note("a picture came through on try $attempt")
                    return bitmap
                }
            } catch (t: Throwable) {
                last = t
            }
            if (attempt < 3) {
                try {
                    Thread.sleep(300L * attempt)
                } catch (t: InterruptedException) {
                    Thread.currentThread().interrupt()
                    break
                }
            }
        }
        note("avatar download failed after 3 tries: ${last?.javaClass?.simpleName}: ${last?.message}")
        return null
    }

    // ------------------------------------------------------------------ the bubble window

    private fun addBubble(act: Activity) {
        main.post {
            val context = appContext ?: act.applicationContext
            // Quiet on purpose: this runs on every poll, and a line each time buries the log.
            val existing = bubbleView
            if (existing != null) {
                // A window the system took away leaves a stale reference behind, and the bubble then
                // never comes back. If it is not on screen, forget it and put a fresh one up.
                if (existing.isAttachedToWindow) return@post
                note("the bubble was gone from the screen; putting it back")
                bubbleView = null
                bubbleParams = null
                bubbleWindow = null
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

            // The window is the circle itself, at whatever size the slider asks for. It used to be
            // the largest bubble with the circle drawn inside, and the transparent margin around a
            // small bubble swallowed taps meant for the app underneath.
            val size = (sizeDp * context.resources.displayMetrics.density).toInt()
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
            if (!savedBubbleX.isNaN() && !savedBubbleY.isNaN()) {
                val roomX = (metrics.widthPixels - size).coerceAtLeast(0)
                val roomY = (metrics.heightPixels - size).coerceAtLeast(0)
                layout.x = (savedBubbleX * roomX).roundToInt().coerceIn(0, roomX)
                layout.y = (savedBubbleY * roomY).roundToInt().coerceIn(0, roomY)
                note("bubble put back where it was left: (${layout.x},${layout.y})")
            }

            val view = BubbleView(context)
            view.setSize(sizeDp)
            view.setLabel(chat?.channelName ?: "")
            view.setUnread(chat?.unread ?: 0)
            view.setBadge(badge)
            view.setOpacity(opacity)
            view.setRing(ringOn, ringColor, ringAlpha)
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

    /**
     * The notification-reply route: Discord's own notifications carry a reply action that lands in
     * the DM without the chat screen. This only reads the manifests, so the log can say which reply
     * receivers Discord has and whether any of them is exported, instead of guessing at one.
     */
    private fun probeReplyReceivers(context: Context) {
        main.post {
            val pm = context.packageManager
            for (name in listOf("com.discord", context.packageName)) {
                try {
                    val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        pm.getPackageInfo(
                            name,
                            PackageManager.PackageInfoFlags.of(PackageManager.GET_RECEIVERS.toLong()),
                        )
                    } else {
                        @Suppress("DEPRECATION")
                        pm.getPackageInfo(name, PackageManager.GET_RECEIVERS)
                    }
                    val receivers = info.receivers ?: emptyArray()
                    val interesting = receivers.filter { receiver ->
                        val cls = receiver.name ?: ""
                        cls.contains("Reply", true) || cls.contains("Notification", true) ||
                            cls.contains("Message", true)
                    }
                    note("$name: ${interesting.size} receivers named reply/notification/message, of ${receivers.size}")
                    for (receiver in interesting.take(10)) {
                        note("  ${receiver.name} exported=${receiver.exported}")
                    }
                } catch (t: Throwable) {
                    note("could not read $name's receivers: ${t.javaClass.simpleName}: ${t.message}")
                }
            }
        }
    }

    /** The script tells us once whether a reply has any route on this build, so the panel can say so. */
    fun setSendAvailable(value: Boolean) {
        if (sendAvailable == value) return
        sendAvailable = value
        note(if (value) "sending is available" else "sending is not available on this build")
        main.post {
            panelView?.setSendAvailable(value)
        }
    }

    /** The settings page is on screen, so the bubble stays for the preview. */
    fun setSettingsOpen(value: Boolean) {
        if (settingsOpen == value) return
        settingsOpen = value
        note(if (value) "settings page open; the bubble stays for the preview" else "settings page closed")
        updateVisibility()
    }

    /** React Native's AppState, straight from the script: the only thing that decides "in front". */
    fun setAppState(state: String?) {
        val value = state?.takeIf { it.isNotEmpty() } ?: "unknown"
        val active = value == "active"
        if (value != lastAppState) {
            lastAppState = value
            note("app state: $value (Discord is ${if (active) "in front" else "not in front"})")
        }
        setForeground(active)
    }

    private fun setForeground(value: Boolean) {
        if (inForeground == value) return
        inForeground = value
        if (value) {
            note("Discord is in front; the bubble steps aside")
            closePanel("Discord came to the front")
        } else {
            note("Discord went to the back; the bubble comes back")
        }
        updateVisibility()
    }

    /**
     * Moves the bubble out of the panel's way while the panel is open.
     *
     * The panel is placed above or below the bubble, but on a phone it is tall enough that the bubble
     * ends up over its messages. It goes to the free side instead, and remembers where it was.
     */
    private fun parkBubbleClearOf(panelX: Int, panelY: Int, panelWidth: Int, panelHeight: Int) {
        val view = bubbleView ?: return
        val windowManager = bubbleWindow ?: return
        val params = bubbleParams ?: return
        val context = appContext ?: activity?.applicationContext ?: return
        val metrics = context.resources.displayMetrics
        val gap = (10 * metrics.density).toInt()
        val side = params.width
        val overlaps = params.x < panelX + panelWidth && params.x + side > panelX &&
            params.y < panelY + panelHeight && params.y + side > panelY
        if (!overlaps) return
        if (parkX == Int.MIN_VALUE) {
            parkX = params.x
            parkY = params.y
        }
        val below = panelY + panelHeight + gap
        val above = panelY - gap - side
        val y = when {
            below + side <= metrics.heightPixels - gap -> below
            above >= gap -> above
            else -> (metrics.heightPixels - side - gap).coerceAtLeast(0)
        }
        val x = params.x.coerceIn(gap, (metrics.widthPixels - side - gap).coerceAtLeast(gap))
        params.x = x
        params.y = y
        try {
            windowManager.updateViewLayout(view, params)
            note("bubble parked clear of the panel at ($x,$y)")
        } catch (t: Throwable) {
            note("the bubble did not move clear of the panel: ${t.javaClass.simpleName}")
        }
    }

    /** Puts the bubble back where it was before the panel opened. */
    private fun unparkBubble() {
        if (parkX == Int.MIN_VALUE) return
        val view = bubbleView
        val windowManager = bubbleWindow
        val params = bubbleParams
        val x = parkX
        val y = parkY
        parkX = Int.MIN_VALUE
        parkY = Int.MIN_VALUE
        if (view == null || windowManager == null || params == null) return
        params.x = x
        params.y = y
        try {
            windowManager.updateViewLayout(view, params)
        } catch (t: Throwable) {
            note("the bubble did not go back: ${t.javaClass.simpleName}")
        }
    }

    /** Drags the open panel by a step, keeping it on screen. */
    private fun movePanel(dx: Int, dy: Int) {
        val windowManager = panelWindow ?: return
        val params = panelParams ?: return
        val view = panelView ?: return
        val context = appContext ?: activity?.applicationContext ?: return
        val metrics = context.resources.displayMetrics
        params.x = (params.x + dx).coerceIn(0, (metrics.widthPixels - params.width).coerceAtLeast(0))
        params.y = (params.y + dy).coerceIn(0, (metrics.heightPixels - params.height).coerceAtLeast(0))
        try {
            windowManager.updateViewLayout(view, params)
        } catch (t: Throwable) {
            note("the panel did not move: ${t.javaClass.simpleName}")
        }
    }

    /** Remembers where the panel was dropped, when the setting asks for it. */
    private fun rememberPanelNow() {
        if (!rememberPanel) return
        val params = panelParams ?: return
        savePanelPosition(params.x, params.y)
        note("panel position saved")
    }

    /** The designer's width and height, applied to the open panel without closing it. */
    private fun resizePanelWindow() {
        val windowManager = panelWindow ?: return
        val params = panelParams ?: return
        val view = panelView ?: return
        val context = appContext ?: activity?.applicationContext ?: return
        val metrics = context.resources.displayMetrics
        val density = metrics.density
        val width = minOf((panelStyle.widthDp * density).toInt(), (metrics.widthPixels - 32 * density).toInt())
        val height = minOf((panelStyle.heightDp * density).toInt(), (metrics.heightPixels * 0.62f).toInt())
        params.width = width
        params.height = height
        params.x = params.x.coerceIn(0, (metrics.widthPixels - width).coerceAtLeast(0))
        params.y = params.y.coerceIn(0, (metrics.heightPixels - height).coerceAtLeast(0))
        try {
            if (width == params.width && height == params.height) return
            windowManager.updateViewLayout(view, params)
            note("panel resized to ${width}x${height}px")
        } catch (t: Throwable) {
            note("the panel did not resize: ${t.javaClass.simpleName}: ${t.message}")
        }
    }

    private fun applyRing() {
        bubbleView?.setRing(ringOn, ringColor, ringAlpha)
        bubbleView?.invalidate()
    }

    /**
     * Draws the bubble at its new size and shrinks the window with it, around the same centre so the
     * bubble does not walk across the screen when the slider moves.
     */
    private fun resizeBubble() {
        val view = bubbleView ?: return
        view.setSize(sizeDp)
        val windowManager = bubbleWindow
        val params = bubbleParams
        val context = appContext ?: activity?.applicationContext
        if (windowManager != null && params != null && context != null) {
            val side = (sizeDp * context.resources.displayMetrics.density).toInt()
            if (params.width != side || params.height != side) {
                val centreX = params.x + params.width / 2
                val centreY = params.y + params.height / 2
                params.width = side
                params.height = side
                params.x = centreX - side / 2
                params.y = centreY - side / 2
                try {
                    windowManager.updateViewLayout(view, params)
                } catch (t: Throwable) {
                    note("the bubble window did not resize: ${t.javaClass.simpleName}: ${t.message}")
                }
            }
        }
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
            // Discord being in front only hides the bubble when he turned that on; the shipped
            // default is that nothing but the switch, a Hide tap or the unread filter hides it.
            val frontHides = inForeground && autoHideInDiscord
            val shouldShow = !scriptGone && (!frontHides || settingsOpen) && !muted &&
                (!onlyUnread || (chat?.unread ?: 0) > 0 || panelOpen)
            // One line per change of mind, with every input in it, so a missing bubble can be read
            // straight off the log instead of guessed at.
            val why = "in front=${inForeground} auto hide=${autoHideInDiscord} settings page=${settingsOpen} muted=${muted} " +
                "unread only=${onlyUnread} unread=${chat?.unread ?: 0} panel=${panelOpen} script gone=${scriptGone}"
            if (shouldShow != bubbleWanted) {
                bubbleWanted = shouldShow
                note(
                    if (shouldShow) {
                        "bubble shown: ${if (settingsOpen) "this settings page is open" else "nothing is hiding it"} ($why)"
                    } else {
                        "bubble hidden: ${when {
                            frontHides && !settingsOpen -> "Discord is in front"
                            muted -> "hidden until a new message"
                            else -> "no unread messages"
                        }} ($why)"
                    },
                )
            }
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
                    frontHides && !settingsOpen -> "Discord is in the front"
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
            closeDismissTarget()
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
                    // Only the circle is a handle: a touch in the window's transparent corners does
                    // nothing, so the touch area matches what he can see at every size.
                    val circle = (sizeDp * touched.context.resources.displayMetrics.density).toInt()
                        .coerceAtMost(touched.width)
                    val centreX = touched.width / 2f
                    val centreY = touched.height / 2f
                    val reach = circle / 2f + ViewConfiguration.get(touched.context).scaledTouchSlop
                    val dxDown = event.x - centreX
                    val dyDown = event.y - centreY
                    if (dxDown * dxDown + dyDown * dyDown > reach * reach) return@setOnTouchListener false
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
                    if (!dragged && (abs(dx) > slop || abs(dy) > slop)) {
                        dragged = true
                        // The X appears the moment the bubble is being moved, so it is there to aim at.
                        showDismissTarget()
                    }
                    if (dragged) {
                        val metrics = touched.context.resources.displayMetrics
                        // The window is the largest bubble; the circle drawn inside it is smaller, so
                        // the window is allowed to overhang by that padding. That is what lets a small
                        // bubble sit flush against the screen edge instead of stopping short.
                        val circle = (sizeDp * metrics.density).toInt().coerceAtMost(layout.width)
                        val inset = ((layout.width - circle) / 2).coerceAtLeast(0)
                        layout.x = (startX + dx).coerceIn(
                            -inset,
                            (metrics.widthPixels - layout.width + inset).coerceAtLeast(-inset),
                        )
                        layout.y = (startY + dy).coerceIn(
                            -inset,
                            (metrics.heightPixels - layout.height + inset).coerceAtLeast(-inset),
                        )
                        try {
                            windowManager.updateViewLayout(touched, layout)
                        } catch (t: Throwable) {
                            note("updateViewLayout failed: ${t.javaClass.simpleName}: ${t.message}")
                        }
                        // The bubble's own middle decides it, not the finger: the window is the largest
                        // bubble and the circle sits inside it, so the finger can be a little off.
                        val bubbleCircle = (sizeDp * metrics.density).toInt().coerceAtMost(layout.width)
                        val centreX = layout.x + layout.width / 2f
                        val centreY = layout.y + layout.height / 2f
                        val reach = bubbleCircle / 2f
                        val hit = dismissHit(centreX, centreY, reach)
                        if (hit != overDismiss) {
                            overDismiss = hit
                            dismissView?.setOver(hit)
                        }
                    }
                    true
                }

                MotionEvent.ACTION_UP -> {
                    touched.isPressed = false
                    if (dragged) {
                        if (overDismiss) {
                            closeDismissTarget()
                            dropToDismiss()
                        } else {
                            closeDismissTarget()
                            note("bubble dragged to (${layout.x},${layout.y})")
                            val metrics = touched.context.resources.displayMetrics
                            saveBubblePosition(
                                layout.x,
                                layout.y,
                                layout.width,
                                layout.height,
                                metrics.widthPixels,
                                metrics.heightPixels,
                            )
                        }
                    } else {
                        closeDismissTarget()
                        note("bubble tapped at (${layout.x},${layout.y})")
                        togglePanel()
                    }
                    true
                }

                MotionEvent.ACTION_CANCEL -> {
                    // The system took the gesture: the bubble stays where it was dropped, and the X
                    // goes away without dismissing anything.
                    touched.isPressed = false
                    closeDismissTarget()
                    true
                }

                else -> false
            }
        }
    }

    // ------------------------------------------------------------------ drag the bubble down to the X

    /** Puts the X at the bottom of the screen while the bubble is being dragged. */
    private fun showDismissTarget() {
        if (dismissView != null) return
        val context = appContext ?: activity?.applicationContext ?: return
        val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return
        val metrics = context.resources.displayMetrics
        val density = metrics.density
        val side = (64 * density).toInt()
        val lift = (96 * density).toInt()

        val target = DismissTarget(context)
        val layout = WindowManager.LayoutParams(
            side,
            side,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        )
        layout.gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
        layout.y = lift
        dismissCx = metrics.widthPixels / 2f
        dismissCy = metrics.heightPixels - lift - side / 2f
        try {
            windowManager.addView(target, layout)
            dismissWindow = windowManager
            dismissView = target
            overDismiss = false
        } catch (t: Throwable) {
            note("the X did not go up: ${t.javaClass.simpleName}: ${t.message}")
        }
    }

    private fun closeDismissTarget() {
        val view = dismissView
        val windowManager = dismissWindow
        dismissView = null
        dismissWindow = null
        overDismiss = false
        if (view == null || windowManager == null) return
        try {
            windowManager.removeView(view)
        } catch (t: Throwable) {
            note("the X did not come down: ${t.javaClass.simpleName}")
        }
    }

    /** Whether the bubble, at this point on screen, is over the X. */
    private fun dismissHit(centreX: Float, centreY: Float, reach: Float): Boolean {
        if (dismissView == null) return false
        val dx = centreX - dismissCx
        val dy = centreY - dismissCy
        val radius = reach + (18f * (appContext?.resources?.displayMetrics?.density ?: 1f))
        return dx * dx + dy * dy <= radius * radius
    }

    /**
     * Dropped on the X: the same hide the panel's Hide button does, without a question, because the
     * drag was the answer. When the setting says a hide means off, the switch goes off with it.
     */
    private fun dropToDismiss() {
        if (hideUntilMessage) {
            hideFromPanel()
            note("dropped on the X: the bubble comes back on the next message")
            return
        }
        hideRequested = true
        hideWasPermanent = true
        muted = true
        enabled = false
        note("dropped on the X: the switch is off now")
        closePanel("dropped on the X")
        removeBubble("dropped on the X")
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

    /**
     * Hiding is not destructive, but it is a tap he may not have meant, so it asks first: a small
     * pane in the panel's own glass, over whatever app is behind it, with Hide and Cancel.
     */
    private fun askToHide() {
        main.post {
            if (confirmView != null) return@post
            val context = appContext ?: activity?.applicationContext ?: return@post
            val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
                ?: return@post
            val density = context.resources.displayMetrics.density

            val card = LinearLayout(context)
            card.orientation = LinearLayout.VERTICAL
            card.setPadding(
                (18 * density).toInt(),
                (16 * density).toInt(),
                (18 * density).toInt(),
                (12 * density).toInt(),
            )
            card.background = GlassBackground(
                density,
                18f,
                panelStyle.bg,
                panelStyle.border,
                true,
                0,
            )

            val title = TextView(context)
            title.text = "Hide the bubble?"
            title.setTextColor(panelStyle.text)
            title.textSize = 15f
            title.typeface = Typeface.DEFAULT_BOLD
            card.addView(title)

            val body = TextView(context)
            body.text = "It comes back when a new message arrives."
            body.setTextColor(panelStyle.other)
            body.textSize = 12f
            val bodyParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            bodyParams.topMargin = (6 * density).toInt()
            card.addView(body, bodyParams)

            val row = LinearLayout(context)
            row.orientation = LinearLayout.HORIZONTAL
            row.gravity = Gravity.END

            val cancel = TextView(context)
            cancel.text = "Cancel"
            cancel.setTextColor(panelStyle.text)
            cancel.textSize = 13f
            cancel.setPadding(
                (14 * density).toInt(),
                (9 * density).toInt(),
                (14 * density).toInt(),
                (9 * density).toInt(),
            )
            cancel.setOnClickListener { closeConfirm() }

            val hide = TextView(context)
            hide.text = "Hide"
            hide.setTextColor(panelStyle.sendText)
            hide.textSize = 13f
            hide.typeface = Typeface.DEFAULT_BOLD
            hide.setPadding(
                (16 * density).toInt(),
                (9 * density).toInt(),
                (16 * density).toInt(),
                (9 * density).toInt(),
            )
            hide.background = GradientDrawable().apply {
                cornerRadius = 12f * density
                setColor(panelStyle.sendColor)
            }
            hide.setOnClickListener {
                closeConfirm()
                hideFromPanel()
            }

            row.addView(cancel)
            val hideParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            hideParams.leftMargin = (6 * density).toInt()
            row.addView(hide, hideParams)

            val rowParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            rowParams.topMargin = (10 * density).toInt()
            rowParams.gravity = Gravity.END
            card.addView(row, rowParams)

            val layout = WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT,
            )
            layout.gravity = Gravity.CENTER
            try {
                windowManager.addView(card, layout)
                confirmView = card
                confirmWindow = windowManager
                note("asked before hiding the bubble")
            } catch (t: Throwable) {
                note("could not ask before hiding: ${t.javaClass.simpleName}: ${t.message}")
                hideFromPanel()
            }
        }
    }

    /**
     * The colour wheel, drawn and dragged in the native half.
     *
     * The settings page is React Native, so a drag there crosses into JS on every move and the dot
     * trails the finger. This is one native view in its own small overlay: the wheel, the dot and
     * the touch handling all live in onTouchEvent, the dot moves on the next frame with nothing in
     * between, and only the colour the finger lets go on is handed back to the script.
     */
    fun openColorWheel(hex: String?, label: String?, startDarkness: Int = 50) {
        main.post {
            if (wheelView != null) return@post
            val context = appContext ?: activity?.applicationContext ?: return@post
            if (!Settings.canDrawOverlays(context)) {
                note("the colour wheel needs Display over other apps")
                return@post
            }
            val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
                ?: return@post
            val density = context.resources.displayMetrics.density
            // A colour left over from a wheel he closed is not this wheel's answer.
            pendingColor = null
            val side = (260 * density).toInt()
            val start = (colorOf(hex, 0xFFFFFFFF.toInt()) or 0xFF000000.toInt())

            // The wheel is a full-brightness palette and the slider is the only thing that takes the
            // colour towards black. The brightness of the colour he already has is not fed back in,
            // so the wheel can never open dark and can never darken a colour twice: it is applied
            // once, on Use, and the swatch shows the same colour the wheel does.
            var picked = fullBrightness(start)
            var darkness = startDarkness.coerceIn(0, 100)

            // The scrim is the whole screen, so a tap anywhere that is not the card is a tap outside
            // it, and the card sits in the middle of it.
            val scrim = FrameLayout(context)
            scrim.setBackgroundColor(0x66000000)
            scrim.setOnClickListener { closeColorWheel(cancelled = true) }

            val card = LinearLayout(context)
            card.orientation = LinearLayout.VERTICAL
            card.gravity = Gravity.CENTER_HORIZONTAL
            card.isClickable = true
            card.setPadding(
                (16 * density).toInt(),
                (14 * density).toInt(),
                (16 * density).toInt(),
                (10 * density).toInt(),
            )
            card.background = GlassBackground(density, 20f, panelStyle.bg, panelStyle.border, true, 0)

            val title = TextView(context)
            title.text = label?.takeIf { it.isNotEmpty() } ?: "Pick a colour"
            title.setTextColor(panelStyle.text)
            title.textSize = 14f
            title.typeface = Typeface.DEFAULT_BOLD
            card.addView(title)

            // What the colour will look like after the slider, beside the wheel.
            val preview = View(context)
            preview.background = swatch(darkened(picked, darkness), density)
            val previewParams = LinearLayout.LayoutParams((40 * density).toInt(), (14 * density).toInt())
            previewParams.topMargin = (6 * density).toInt()
            card.addView(preview, previewParams)

            val wheel = ColorWheelView(context, start) { value ->
                picked = value or 0xFF000000.toInt()
                preview.background = swatch(darkened(picked, darkness), density)
            }
            wheel.setDarkness(darkness)
            val wheelParams = LinearLayout.LayoutParams(side, side)
            wheelParams.topMargin = (6 * density).toInt()
            card.addView(wheel, wheelParams)

            // The slider is a brightness scale: 0 is the colour as bright as it goes and 100 is
            // black. It is pinned left to right, because the app follows the phone's language and an
            // Arabic layout mirrors a slider: with it mirrored, dragging left made the colour darker
            // and the two ends read the wrong way round.
            val scale = LinearLayout(context)
            scale.orientation = LinearLayout.HORIZONTAL
            scale.layoutDirection = View.LAYOUT_DIRECTION_LTR
            val darkWord = TextView(context)
            darkWord.text = "Brightness"
            darkWord.setTextColor(panelStyle.other)
            darkWord.textSize = 10f
            val brightWord = TextView(context)
            brightWord.text = "Darkness"
            brightWord.setTextColor(panelStyle.other)
            brightWord.textSize = 10f
            brightWord.gravity = Gravity.END
            scale.addView(darkWord, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            scale.addView(brightWord, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            val scaleParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
            scaleParams.topMargin = (6 * density).toInt()
            card.addView(scale, scaleParams)

            val darknessRow = LinearLayout(context)
            darknessRow.orientation = LinearLayout.HORIZONTAL
            darknessRow.gravity = Gravity.CENTER_VERTICAL
            darknessRow.layoutDirection = View.LAYOUT_DIRECTION_LTR
            val darknessValue = TextView(context)
            darknessValue.text = darkness.toString()
            darknessValue.setTextColor(panelStyle.other)
            darknessValue.textSize = 12f
            darknessValue.setPadding((6 * density).toInt(), 0, (6 * density).toInt(), 0)
            darknessRow.addView(darknessValue)
            val bar = SeekBar(context)
            bar.layoutDirection = View.LAYOUT_DIRECTION_LTR
            bar.max = 100
            bar.progress = darkness
            bar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(seek: SeekBar?, value: Int, fromUser: Boolean) {
                    darkness = value.coerceIn(0, 100)
                    darknessValue.text = darkness.toString()
                    wheel.setDarkness(darkness)
                    preview.background = swatch(darkened(picked, darkness), density)
                }

                override fun onStartTrackingTouch(seek: SeekBar?) {}

                override fun onStopTrackingTouch(seek: SeekBar?) {}
            })
            darknessRow.addView(bar, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            val darknessParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
            darknessParams.topMargin = (4 * density).toInt()
            card.addView(darknessRow, darknessParams)

            // Cancel and Use, side by side under the slider.
            val buttons = LinearLayout(context)
            buttons.orientation = LinearLayout.HORIZONTAL
            buttons.gravity = Gravity.END
            val cancel = TextView(context)
            cancel.text = "Cancel"
            cancel.setTextColor(panelStyle.other)
            cancel.textSize = 12f
            cancel.setPadding(
                (12 * density).toInt(),
                (8 * density).toInt(),
                (12 * density).toInt(),
                (6 * density).toInt(),
            )
            cancel.setOnClickListener { closeColorWheel(cancelled = true) }
            buttons.addView(cancel)
            val use = TextView(context)
            use.text = "Use"
            use.setTextColor(panelStyle.sendText)
            use.textSize = 12f
            use.typeface = Typeface.DEFAULT_BOLD
            use.setPadding(
                (16 * density).toInt(),
                (8 * density).toInt(),
                (16 * density).toInt(),
                (6 * density).toInt(),
            )
            use.background = GradientDrawable().apply {
                cornerRadius = 14f * density
                setColor(panelStyle.sendColor)
            }
            use.setOnClickListener {
                val chosen = darkened(picked, darkness)
                pendingColor = String.format(java.util.Locale.ROOT, "#%06x", 0xFFFFFF and chosen)
                lastColorDarkness = darkness
                note("colour picked: $pendingColor (darkness $darkness)")
                closeColorWheel()
            }
            val useParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            useParams.leftMargin = (8 * density).toInt()
            buttons.addView(use, useParams)
            card.addView(buttons, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))

            scrim.addView(
                card,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    Gravity.CENTER,
                ),
            )

            val layout = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT,
            )
            layout.gravity = Gravity.CENTER
            try {
                windowManager.addView(scrim, layout)
                wheelView = scrim
                wheelWindow = windowManager
                note("colour wheel open (darkness slider and tap-outside-close)")
            } catch (t: Throwable) {
                note("could not open the colour wheel: ${t.javaClass.simpleName}: ${t.message}")
            }
        }
    }

    /** The same hue and strength at full brightness: what the wheel hands back before the slider. */
    private fun fullBrightness(colour: Int): Int {
        val hsv = FloatArray(3)
        Color.colorToHSV(colour, hsv)
        return Color.HSVToColor(floatArrayOf(hsv[0], hsv[1], 1f))
    }

    /**
     * The colour at the slider's position: 50 is the colour itself, below 50 it moves towards white
     * and above 50 towards black, so each side of the middle moves away from it its own way.
     */
    private fun darkened(colour: Int, percent: Int): Int {
        val position = percent.coerceIn(0, 100)
        val r = (colour ushr 16) and 0xFF
        val g = (colour ushr 8) and 0xFF
        val b = colour and 0xFF
        fun shade(channel: Int): Int {
            if (position == 50) return channel
            return if (position < 50) {
                val towardsWhite = (50 - position) / 50f
                (channel + (255 - channel) * towardsWhite).roundToInt()
            } else {
                val towardsBlack = (position - 50) / 50f
                (channel * (1f - towardsBlack)).roundToInt()
            }
        }
        return (0xFF shl 24) or (shade(r) shl 16) or (shade(g) shl 8) or shade(b)
    }

    /** The little block that shows the colour the wheel and the slider have arrived at. */
    private fun swatch(colour: Int, density: Float): GradientDrawable = GradientDrawable().apply {
        cornerRadius = 7f * density
        setColor(colour or 0xFF000000.toInt())
        setStroke((1 * density).toInt(), 0x55FFFFFF)
    }

    /** Where the slider was left when the last colour was taken. */
    fun takeColorDarkness(): Int? = lastColorDarkness

    /** Whether the wheel is on screen. The settings page stops waiting when it is not. */
    fun colorWheelOpen(): Boolean = wheelView != null

    /** The colour the finger let go on, once. */
    fun takeColor(): String? {
        val value = pendingColor
        pendingColor = null
        if (value != null) note("the script took the colour $value")
        return value
    }

    private fun closeColorWheel(cancelled: Boolean = false) {
        // Cancel is not a colour and never writes over one: a tap on the scrim that lands after Use
        // must not wipe the colour Use just handed over. Nothing is put in the script's hand, and it
        // asks colorWheelOpen whether the wheel is gone instead of reading an empty answer as one.
        val view = wheelView
        val windowManager = wheelWindow
        wheelView = null
        wheelWindow = null
        if (view == null || windowManager == null) return
        try {
            windowManager.removeView(view)
            note("colour wheel closed")
        } catch (t: Throwable) {
            note("could not close the colour wheel: ${t.javaClass.simpleName}")
        }
    }

    /** Takes the confirmation off screen, if it is up. */
    private fun closeConfirm() {
        val view = confirmView
        val windowManager = confirmWindow
        confirmView = null
        confirmWindow = null
        if (view == null || windowManager == null) return
        try {
            windowManager.removeView(view)
        } catch (t: Throwable) {
            note("could not close the confirmation: ${t.javaClass.simpleName}")
        }
    }

    fun hideFromPanel() {
        hideRequested = true
        // The panel's Hide always means "until a message", which is what its confirmation promises,
        // whatever the switch in settings says about hiding.
        hideWasPermanent = false
        muted = true
        note("bubble hidden until the next message")
        closePanel("hidden from the panel")
        removeBubble("hidden from the panel")
    }

    /** The settings page's "Bring the bubble back": clears every reason it could be hidden. */
    fun showBubble(): Map<String, Any?> {
        muted = false
        hideWasPermanent = false
        if (!enabled) {
            enabled = true
            note("bubble brought back by hand")
        }
        // A bring-back that leaves the bubble hidden again would be worse than no button at all, so
        // it drops the unread rule too; the settings page turns its switch off to match.
        if (onlyUnread) {
            onlyUnread = false
            note("'show only with unread messages' was on, so it is off now: the bubble stays on screen")
        }
        note("the bubble was brought back by hand")
        updateVisibility()
        return snapshot()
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
            val width = minOf((panelStyle.widthDp * density).toInt(), (metrics.widthPixels - 32 * density).toInt())
            val bubbleSize = (sizeDp * density).toInt()
            val gap = (10 * density).toInt()
            val keyboard = (metrics.heightPixels * 0.32f).toInt()
            // The bubble window is the circle now, so the inset is what is left of it, not of the
            // largest bubble the window used to be.
            val windowSize = bubbleParams?.width ?: bubbleSize
            val windowInset = ((windowSize - bubbleSize) / 2).coerceAtLeast(0)
            val bubbleTop = (bubbleParams?.y ?: 0) + windowInset
            val bubbleBottom = bubbleTop + bubbleSize
            val roomBelow = metrics.heightPixels - keyboard - bubbleBottom - gap
            val roomAbove = bubbleTop - gap
            val desired = minOf((panelStyle.heightDp * density).toInt(), (metrics.heightPixels * 0.62f).toInt())
            val smallest = (metrics.heightPixels * 0.28f).toInt()
            // Sit on the side with more room, and never overlap the bubble.
            val below = roomBelow >= desired || roomBelow >= roomAbove
            var height = if (below) minOf(desired, maxOf(roomBelow, smallest)) else minOf(desired, maxOf(roomAbove, smallest))

            val layout = WindowManager.LayoutParams(
                width,
                height,
                overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT,
            )
            layout.gravity = Gravity.TOP or Gravity.START
            val bubble = bubbleParams
            val bubbleCentre = (bubble?.x ?: 0) + (bubble?.width ?: (MAX_BUBBLE_DP * density).toInt()) / 2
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
            if (rememberPanel && savedPanelX != Int.MIN_VALUE) {
                layout.x = savedPanelX.coerceIn(0, (metrics.widthPixels - width).coerceAtLeast(0))
                layout.y = savedPanelY.coerceIn(0, (metrics.heightPixels - height).coerceAtLeast(0))
                note("panel put back where it was left")
            }
            note("panel placed ${if (below) "below" else "above"} the bubble at (${layout.x},${layout.y}), ${width}x${height}px")
            // The bubble must not sit on the panel's messages while it is open: it steps clear of it
            // and comes back to where he left it when the panel closes.
            parkBubbleClearOf(layout.x, layout.y, width, height)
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
                    note("reply handed to the script")
                },
                onExpression = { picked ->
                    pendingExpression = picked
                    note("a picked expression is waiting for the script")
                },
                onHide = { askToHide() },
                onList = { toggleDmList() },
                onClose = { closePanel("the X in the panel") },
                onDrag = { dx, dy -> movePanel(dx, dy) },
                onDragEnd = { rememberPanelNow() },
                onPicture = { panelView?.show(chat, avatar, myAvatar) },
                onPicker = { tab -> requestPicker(tab) },
                onFocus = { want -> panelFocus(want) },
                style = panelStyle,
            )
            view.setAvatarCache(avatarCache)
            view.setSendAvailable(sendAvailable)
            view.setTileSizes(stickerTileDp, emojiTileDp)
            // The look is sent by the script at start now, and its background picture with it; a panel
            // opened after a restart used to come up without either until the settings page was opened.
            view.setPicture(panelPicture)
            view.setExpressions(pickerEmojis, pickerStickers, pickerGuilds, pickerLoading)
            view.setNote(panelNote)
            view.show(chat, avatar, myAvatar)

            try {
                windowManager.addView(view, layout)
                panelWindow = windowManager
                panelParams = layout
                panelView = view
                panelOpen = true
                note("panel opened at (${layout.x},${layout.y}), ${width}x${height}px")
                val flags = layout.flags
                note(
                    "panel flags: not focusable " +
                        (flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE != 0) +
                        ", touches outside it pass through " +
                        (flags and WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL != 0),
                )
            } catch (t: Throwable) {
                note("the panel did not open: ${t.javaClass.simpleName}: ${t.message}")
                Log.w(TAG, "panel addView failed", t)
            }
        }
    }

    /**
     * The panel's window is not focusable, so it never holds the app's focus and the keyboard stays
     * with whatever is underneath. It takes focus only while he is typing in its field, and gives it
     * back as soon as the field lets go.
     */
    private fun panelFocus(want: Boolean) {
        main.post {
            val view = panelView ?: return@post
            val windowManager = panelWindow ?: return@post
            val layout = panelParams ?: return@post
            val flag = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            val notFocusable = layout.flags and flag != 0
            if (want == !notFocusable) return@post
            layout.flags = if (want) layout.flags and flag.inv() else layout.flags or flag
            try {
                windowManager.updateViewLayout(view, layout)
                if (want) {
                    view.takeKeyboard()
                    note("panel took focus for typing")
                } else {
                    view.dropKeyboard()
                    note("panel gave focus back to the app")
                }
            } catch (t: Throwable) {
                note("panel focus change failed: ${t.javaClass.simpleName}: ${t.message}")
            }
        }
    }

    /**
     * The conversation list: every DM he has, in the panel's own glass, newest first. Tapping a row
     * picks that conversation; the panel stays on it until he picks another.
     */
    private fun toggleDmList() {
        if (dmListView != null) {
            closeDmList()
            return
        }
        val context = appContext ?: activity?.applicationContext ?: return
        val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return
        val density = context.resources.displayMetrics.density
        val metrics = context.resources.displayMetrics
        val rowHeight = (46 * density).toInt()

        val list = LinearLayout(context)
        list.orientation = LinearLayout.VERTICAL
        list.setPadding(rowHeight / 6, rowHeight / 6, rowHeight / 6, rowHeight / 6)
        list.setBackgroundColor(0xF21E1F24.toInt())

        if (dms.isEmpty()) {
            val empty = TextView(context)
            empty.text = "No conversations yet"
            empty.setTextColor(0xFFB9BBC4.toInt())
            empty.textSize = 13f
            empty.setPadding(rowHeight / 4, rowHeight / 4, rowHeight / 4, rowHeight / 4)
            list.addView(empty)
        }

        for (row in dms) {
            val line = LinearLayout(context)
            line.orientation = LinearLayout.HORIZONTAL
            line.gravity = Gravity.CENTER_VERTICAL
            line.setPadding(rowHeight / 5, rowHeight / 8, rowHeight / 5, rowHeight / 8)

            val face = AvatarView(context)
            face.setPicture(avatarCache[row.avatarUrl])
            if (row.avatarUrl.isNotEmpty() && avatarCache[row.avatarUrl] == null) {
                val url = row.avatarUrl
                Thread {
                    val bitmap = avatarCache[url] ?: download(url)
                    if (bitmap != null) {
                        remember(url, bitmap)
                        main.post { face.setPicture(bitmap) }
                    }
                }.start()
            }
            val side = (30 * density).toInt()
            val faceParams = LinearLayout.LayoutParams(side, side)
            faceParams.rightMargin = (10 * density).toInt()
            line.addView(face, faceParams)

            val name = TextView(context)
            name.text = row.name
            name.setTextColor(0xFFF2F3F5.toInt())
            name.textSize = 14f
            name.maxLines = 1
            line.addView(name, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

            if (row.unread > 0) {
                val badge = TextView(context)
                badge.text = if (row.unread > 99) "99+" else row.unread.toString()
                badge.setTextColor(0xFFFFFFFF.toInt())
                badge.textSize = 11f
                badge.gravity = Gravity.CENTER
                badge.setPadding((7 * density).toInt(), 0, (7 * density).toInt(), 0)
                badge.background = GradientDrawable().apply {
                    cornerRadius = 10f * density
                    setColor(0xFFF23F43.toInt())
                }
                line.addView(
                    badge,
                    LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, (20 * density).toInt()),
                )
            }

            line.setOnClickListener {
                pendingPick = row.id
                note("he picked a conversation")
                closeDmList()
            }
            list.addView(line, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, rowHeight))
        }

        val scroll = ScrollView(context)
        scroll.addView(list)
        val layout = WindowManager.LayoutParams(
            minOf(metrics.widthPixels - (16 * density).toInt(), (320 * density).toInt()),
            minOf((metrics.heightPixels * 0.55f).toInt(), rowHeight * 8),
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        )
        layout.gravity = Gravity.CENTER
        try {
            windowManager.addView(scroll, layout)
            dmListWindow = windowManager
            dmListView = scroll
            note("the DM list is open with ${dms.size} conversations")
        } catch (t: Throwable) {
            note("the DM list did not open: ${t.javaClass.simpleName}: ${t.message}")
        }
    }

    private fun closeDmList() {
        val view = dmListView
        val windowManager = dmListWindow
        dmListView = null
        dmListWindow = null
        if (view == null || windowManager == null) return
        try {
            windowManager.removeView(view)
        } catch (t: Throwable) {
            note("DM list removeView failed: ${t.javaClass.simpleName}: ${t.message}")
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
            unparkBubble()
            closeDmList()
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

    /**
     * Opens Android's own screen for the "Display over other apps" permission.
     *
     * The shape that failed twice, and why:
     *
     * - 1.0.1 started the intent from the application context with a new task on it, and nothing
     *   appeared. A start from a context that is not the screen in front is what Android 10 and later
     *   refuse, and it refuses it silently: startActivity returns, no exception, no window.
     * - 1.0.2 added a resolveActivity check in front of each attempt. On Android 11 and later that
     *   check answers null for intents the app is not declared to see, so every overlay attempt was
     *   skipped before it was ever started - including the activity one, which is the one that works.
     *
     * So: the activity that is on screen starts it, with no resolve gate in the way, and a throw is
     * the only thing that moves on to the next shape. One line per attempt, with the context and the
     * intent, so the next log says which one was reached.
     */
    fun openOverlaySettings() {
        val act = activity
        val context = appContext ?: act?.applicationContext
        if (context == null) {
            note("permission screen: no context yet, so it cannot open")
            return
        }
        if (act == null && !permissionRetry) {
            // Without an activity every attempt below is a background start, which Android refuses
            // without saying so. Ask the host for the screen that is in front and try again there.
            permissionRetry = true
            note("permission screen: no activity held yet, asking the host for one")
            scope?.withAppActivity { ready ->
                activity = ready
                note("permission screen: activity arrived (${ready.javaClass.name}), opening again")
                main.post {
                    permissionRetry = false
                    openOverlaySettings()
                }
            }
            return
        }

        val packageName = context.packageName
        val overlay = Settings.ACTION_MANAGE_OVERLAY_PERMISSION
        val details = Settings.ACTION_APPLICATION_DETAILS_SETTINGS
        note(
            "permission screen: start activity=${act?.javaClass?.name ?: "none"} " +
                "package=$packageName allowed=${Settings.canDrawOverlays(context)}",
        )

        // The activity first, with no new task on it: the screen he is looking at is what starts it.
        if (act != null) {
            if (tryOpen(act, Intent(overlay, Uri.parse("package:$packageName")), "activity")) return
            if (tryOpen(act, Intent(overlay), "activity/list")) return
            if (tryOpen(act, Intent(details, Uri.parse("package:$packageName")), "activity/details")) return
        }

        // Then the application context, which needs a new task to start a screen at all.
        val task = Intent.FLAG_ACTIVITY_NEW_TASK
        if (tryOpen(context, Intent(overlay, Uri.parse("package:$packageName")).addFlags(task), "applicationContext")) return
        if (tryOpen(context, Intent(overlay).addFlags(task), "applicationContext/list")) return
        if (tryOpen(context, Intent(details, Uri.parse("package:$packageName")).addFlags(task), "applicationContext/details")) return
        note("permission screen: nothing opened for $packageName")
    }

    /** One start, one line: which context, which intent, and the exception if it threw. */
    private fun tryOpen(from: android.content.Context, intent: Intent, label: String): Boolean {
        val where = if (from is Activity) "activity" else "applicationContext"
        return try {
            from.startActivity(intent)
            note("permission screen via $label: started from $where, ${intent.action} ${intent.data ?: "no data"}")
            true
        } catch (error: Throwable) {
            note(
                "permission screen via $label: $where threw ${error.javaClass.simpleName}" +
                    (error.message?.let { ": $it" } ?: ""),
            )
            false
        }
    }

    /**
     * What the button has to work with, as one line: the activity it holds, whether that activity is
     * the one in front, the package the app runs in, whether the permission is granted, and what each
     * of the three intents answers when asked whether anything would take it.
     */
    fun permissionReport(): String {
        val act = activity
        val context = appContext ?: act?.applicationContext
        if (context == null) return "permission report: no context yet"
        val packageName = context.packageName
        val manager = context.packageManager
        fun answers(intent: Intent): String = try {
            intent.resolveActivity(manager)?.let { it.packageName } ?: "nothing"
        } catch (error: Throwable) {
            "asked and threw ${error.javaClass.simpleName}"
        }
        val overlay = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
        val list = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
        val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
        return "permission report: activity=${act?.javaClass?.name ?: "none"} " +
            "front=${act?.hasWindowFocus() ?: false} package=$packageName " +
            "allowed=${Settings.canDrawOverlays(context)} " +
            "answers overlay=${answers(overlay)} list=${answers(list)} details=${answers(details)}"
    }

    fun permissionOnly(): Map<String, Any?> {
        val context = appContext ?: activity?.applicationContext
        return mapOf(
            "granted" to (context != null && Settings.canDrawOverlays(context)),
            "package" to (context?.packageName ?: ""),
        )
    }

    fun snapshot(): Map<String, Any?> {
        // Every bridge call from the script is a heartbeat, not only a push: the poll asks for the
        // state every few seconds even when the chat has not changed.
        lastScriptPing = System.currentTimeMillis()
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
            // Bumped when the picker opens and its lists are empty or stale: the script answers on
            // the tick it already makes, and nothing is built until it does.
            "pickerRequest" to pickerRequest,
            "pickerTab" to pickerTabWanted,
        )
    }

    // ------------------------------------------------------------------ state on disk

    private fun positionFile(pluginScope: PluginScope): File = File(pluginScope.storageDir, "panel-position.txt")

    private fun bubblePositionFile(pluginScope: PluginScope): File = File(pluginScope.storageDir, "bubble-position.txt")

    /** The bubble's last place, as two fractions of the room it can move in. */
    private fun readBubblePosition() {
        val pluginScope = scope ?: return
        try {
            val file = bubblePositionFile(pluginScope)
            if (!file.isFile) return
            val parts = file.readText().trim().split(",")
            if (parts.size != 2) return
            val x = parts[0].trim().toFloatOrNull()
            val y = parts[1].trim().toFloatOrNull()
            if (x == null || y == null || !x.isFinite() || !y.isFinite()) return
            savedBubbleX = x.coerceIn(0f, 1f)
            savedBubbleY = y.coerceIn(0f, 1f)
            note("bubble position read: $savedBubbleX,$savedBubbleY of the room it has")
        } catch (t: Throwable) {
            note("could not read the bubble position: ${t.message}")
        }
    }

    /**
     * Saves where the bubble was dropped. Fractions rather than pixels: the same place on the screen
     * after a rotation, and a spot that cannot fall off a smaller screen when it is restored.
     */
    private fun saveBubblePosition(
        x: Int,
        y: Int,
        width: Int,
        height: Int,
        screenWidth: Int,
        screenHeight: Int,
    ) {
        val pluginScope = scope ?: return
        val roomX = (screenWidth - width).coerceAtLeast(1)
        val roomY = (screenHeight - height).coerceAtLeast(1)
        val fx = (x.toFloat() / roomX).coerceIn(0f, 1f)
        val fy = (y.toFloat() / roomY).coerceIn(0f, 1f)
        savedBubbleX = fx
        savedBubbleY = fy
        try {
            pluginScope.storageDir.mkdirs()
            bubblePositionFile(pluginScope).writeText("$fx,$fy")
            note("bubble position saved: $fx,$fy of the room it has")
        } catch (t: Throwable) {
            note("could not save the bubble position: ${t.message}")
        }
    }

    private fun readPanelPosition() {
        val pluginScope = scope ?: return
        try {
            val file = positionFile(pluginScope)
            if (!file.isFile) return
            val parts = file.readText().trim().split(",")
            if (parts.size == 2) {
                savedPanelX = parts[0].toInt()
                savedPanelY = parts[1].toInt()
            }
        } catch (t: Throwable) {
            note("could not read the panel position: ${t.message}")
        }
    }

    private fun savePanelPosition(x: Int, y: Int) {
        val pluginScope = scope ?: return
        savedPanelX = x
        savedPanelY = y
        try {
            pluginScope.storageDir.mkdirs()
            positionFile(pluginScope).writeText("$x,$y")
        } catch (t: Throwable) {
            note("could not save the panel position: ${t.message}")
        }
    }

    // ------------------------------------------------------------------ log

    fun note(line: String) {
        // A line is cut at LOG_LINE_CHARS and the whole buffer is held under LOG_CHARS: the count of
        // lines alone said nothing about size, and a log of 200 long lines is the 237 KB he could not
        // send. Oldest lines go first, and the newest is always kept.
        val clean = if (line.length > LOG_LINE_CHARS) line.take(LOG_LINE_CHARS) + " ..." else line
        synchronized(lock) {
            lines.add(clean)
            while (lines.size > LOG_LIMIT) lines.removeAt(0)
            var held = lines.sumOf { it.length }
            while (held > LOG_CHARS && lines.size > 20) {
                held -= lines.removeAt(0).length
            }
        }
        Log.i(TAG, clean)
    }

    fun logText(): String = synchronized(lock) {
        if (lines.isEmpty()) "Floating Bubbles: nothing logged yet." else lines.joinToString("\n")
    }

    fun clearLog() {
        synchronized(lock) { lines.clear() }
        note("log cleared")
    }
}

/** The X at the bottom of the screen: the bubble is dropped on it to dismiss it. */
internal class DismissTarget(context: Context) : View(context) {
    private val density = context.resources.displayMetrics.density
    private val disc = Paint(Paint.ANTI_ALIAS_FLAG)
    private val cross = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 2.5f * density
        strokeCap = Paint.Cap.ROUND
    }
    private var over = false

    init {
        setBackgroundColor(Color.TRANSPARENT)
    }

    /** Red and solid while the bubble is over it, so it is clear what letting go will do. */
    fun setOver(value: Boolean) {
        if (over == value) return
        over = value
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val radius = minOf(width, height) / 2f
        val centreX = width / 2f
        val centreY = height / 2f
        disc.color = if (over) 0xFFF23F43.toInt() else 0xD91E1F24.toInt()
        canvas.drawCircle(centreX, centreY, radius, disc)
        cross.color = if (over) 0xFFFFFFFF.toInt() else 0xFFE3E5E8.toInt()
        val arm = radius * 0.32f
        canvas.drawLine(centreX - arm, centreY - arm, centreX + arm, centreY + arm, cross)
        canvas.drawLine(centreX + arm, centreY - arm, centreX - arm, centreY + arm, cross)
    }
}

/** The bubble: the chat's avatar in a circle, with the unread count on the corner. */
/** The first letters of a name, at most two: "CutieMahiroChan" gives "C", "John Doe" gives "JD". */
internal fun initialsOf(name: String): String {
    val words = name.trim().split(' ', '.', '_', '-').filter { it.isNotEmpty() }
    val letters = StringBuilder()
    for (word in words) {
        val first = word.firstOrNull { it.isLetterOrDigit() } ?: continue
        letters.append(first.uppercaseChar())
        if (letters.length >= 2) break
    }
    return letters.toString()
}

/** Reads a colour from the settings: "#rrggbb", "#aarrggbb", a number, or nothing. */
internal fun colorOf(value: Any?, fallback: Int): Int {
    return try {
        when (value) {
            is Number -> value.toInt()
            is String -> {
                val text = value.trim().removePrefix("#")
                when (text.length) {
                    6 -> (0xFF000000L or text.toLong(16)).toInt()
                    8 -> text.toLong(16).toInt()
                    else -> fallback
                }
            }
            else -> fallback
        }
    } catch (t: Throwable) {
        fallback
    }
}

/** The same colour, softened: used for the muted system lines in the panel. */
internal fun fade(color: Int, factor: Float): Int {
    val alpha = (Color.alpha(color) * factor).toInt().coerceIn(0, 255)
    return Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color))
}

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
    private val initialsPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        textAlign = Paint.Align.CENTER
        typeface = Typeface.DEFAULT_BOLD
    }
    private var label = ""
    private var unread = 0
    private var showBadge = true
    private var showRing = true
    private var ringStrength = 100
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

    /** Who the bubble stands for, so a chat with no picture still reads as that chat. */
    fun setLabel(text: String) {
        label = text
    }

    fun setBadge(show: Boolean) {
        showBadge = show
    }

    /** The ring around the bubble: on or off, in the colour and strength the settings page picked. */
    fun setRing(show: Boolean, color: Int, strength: Int = 100) {
        showRing = show
        ring.color = color
        ringStrength = strength.coerceIn(0, 100)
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
        ring.alpha = (alpha * ringStrength / 100).coerceIn(0, 255)
        placeholder.alpha = alpha
        // The picture fades too, otherwise a loaded avatar hides the skin and the slider does nothing.
        avatarPaint.alpha = alpha

        // The blurple disc is the bubble's stand-in for a chat with no picture, not a backdrop for
        // one: painted under a picture it showed through every transparent part of it, so a cut-out
        // profile picture came out as a blue circle with the artwork on top.
        val picture = avatar
        if (picture == null) canvas.drawOval(oval, fill)

        clip.reset()
        clip.addOval(oval, Path.Direction.CW)
        canvas.save()
        canvas.clipPath(clip)
        if (picture != null) {
            val source = Rect(0, 0, picture.width, picture.height)
            canvas.drawBitmap(picture, source, oval, avatarPaint)
        } else {
            // No picture: their initials, in the middle of the disc. The outline of a person that
            // used to be drawn here read as nothing at all on a phone, which is what "it shows only
            // a blue background" was about.
            val letters = initialsOf(label)
            if (letters.isEmpty()) {
                val centreX = oval.centerX()
                val headRadius = diameter * 0.135f
                canvas.drawCircle(centreX, oval.top + diameter * 0.34f, headRadius, placeholder)
                val shoulders = RectF(
                    centreX - diameter * 0.26f,
                    oval.top + diameter * 0.60f,
                    centreX + diameter * 0.26f,
                    oval.top + diameter * 0.93f,
                )
                canvas.drawOval(shoulders, placeholder)
            } else {
                initialsPaint.textSize = diameter * if (letters.length > 1) 0.34f else 0.42f
                initialsPaint.alpha = (alpha * 0.95f).toInt().coerceIn(0, 255)
                val baseline = oval.centerY() - (initialsPaint.descent() + initialsPaint.ascent()) / 2f
                canvas.drawText(letters, oval.centerX(), baseline, initialsPaint)
            }
        }
        canvas.restore()

        if (showRing) canvas.drawOval(oval, ring)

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

/**
 * Everything the panel designer can change, with the values the plugin ships with.
 *
 * The native half owns the drawing, so the settings page sends this whole object every time a
 * control moves and the panel redraws in place.
 */
internal data class PanelStyle(
	val theme: String = "glass",
	val bg: Int = 0x8C101114.toInt(),
	val border: Int = 0x8CFFFFFF.toInt(),
	val text: Int = 0xFFE3E5E8.toInt(),
	val name: Int = 0xFFFFFFFF.toInt(),
	val mine: Int = 0xFFB5C4FF.toInt(),
	val other: Int = 0xFFE3E5E8.toInt(),
	val radiusDp: Float = 22f,
	val widthDp: Float = 320f,
	val heightDp: Float = 380f,
	val msgSp: Float = 13f,
	val nameSp: Float = 11f,
	val titleSp: Float = 16f,
	val gapDp: Float = 6f,
	val sendColor: Int = 0xFF5865F2.toInt(),
	val sendText: Int = 0xFFFFFFFF.toInt(),
	val fieldColor: Int = 0x1FFFFFFF,
	/**
	 * The colour of the text in the message box. Zero means "work it out": the box's own colour
	 * decides whether that is dark ink or light ink, so a white box never gets white text again.
	 */
	val fieldText: Int = 0,
	val showHeader: Boolean = true,
	val showAvatar: Boolean = true,
	val showClose: Boolean = true,
	val showHide: Boolean = true,
	val avatarBeside: Boolean = false,
	val nameMine: Int = 0xFFFFFFFF.toInt(),
	val nameOther: Int = 0xFFFFFFFF.toInt(),
	val imageUrl: String = "",
	val blur: Float = 0f,
	val dim: Int = 40,
	val glass: Boolean = true,
	/**
	 * Send a picked emoji or sticker as the real thing: a sticker message with `sticker_ids`, and
	 * an emoji as Discord's own markup, instead of a link. The script decides and falls back.
	 */
	val sendReal: Boolean = false,
)

internal fun parsePanelStyle(root: JSONObject?, fallback: PanelStyle): PanelStyle {
	if (root == null) return fallback
	return PanelStyle(
		theme = root.optString("theme", fallback.theme),
		bg = colorOf(root.opt("bg"), fallback.bg),
		border = colorOf(root.opt("border"), fallback.border),
		text = colorOf(root.opt("text"), fallback.text),
		name = colorOf(root.opt("name"), fallback.name),
		mine = colorOf(root.opt("mine"), fallback.mine),
		other = colorOf(root.opt("other"), fallback.other),
		radiusDp = root.optDouble("radiusDp", fallback.radiusDp.toDouble()).toFloat().coerceIn(0f, 40f),
		widthDp = root.optDouble("widthDp", fallback.widthDp.toDouble()).toFloat().coerceIn(220f, 420f),
		heightDp = root.optDouble("heightDp", fallback.heightDp.toDouble()).toFloat().coerceIn(240f, 640f),
		msgSp = root.optDouble("msgSp", fallback.msgSp.toDouble()).toFloat().coerceIn(9f, 22f),
		nameSp = root.optDouble("nameSp", fallback.nameSp.toDouble()).toFloat().coerceIn(8f, 20f),
		titleSp = root.optDouble("titleSp", fallback.titleSp.toDouble()).toFloat().coerceIn(10f, 26f),
		gapDp = root.optDouble("gapDp", fallback.gapDp.toDouble()).toFloat().coerceIn(0f, 24f),
		sendColor = colorOf(root.opt("sendColor"), fallback.sendColor),
		sendText = colorOf(root.opt("sendText"), fallback.sendText),
		fieldColor = colorOf(root.opt("fieldColor"), fallback.fieldColor),
		fieldText = colorOf(root.opt("fieldText"), fallback.fieldText),
		showHeader = root.optBoolean("showHeader", fallback.showHeader),
		showAvatar = root.optBoolean("showAvatar", fallback.showAvatar),
		showClose = root.optBoolean("showClose", fallback.showClose),
		showHide = root.optBoolean("showHide", fallback.showHide),
		avatarBeside = root.optBoolean("avatarBeside", fallback.avatarBeside),
		nameMine = colorOf(root.opt("nameMine"), fallback.nameMine),
		nameOther = colorOf(root.opt("nameOther"), fallback.nameOther),
		imageUrl = root.optString("imageUrl", fallback.imageUrl),
		blur = root.optDouble("blur", fallback.blur.toDouble()).toFloat().coerceIn(0f, 40f),
		dim = root.optInt("dim", fallback.dim).coerceIn(0, 100),
		glass = root.optBoolean("glass", fallback.glass),
		sendReal = root.optBoolean("sendReal", fallback.sendReal),
	)
}


/** The strings of a JSON array, in order, skipping anything that is not a string. */
internal fun stringsOf(array: JSONArray?): List<String> {
    if (array == null) return emptyList()
    val values = ArrayList<String>(array.length())
    for (index in 0 until array.length()) {
        val value = array.optString(index, "")
        if (value.isNotEmpty()) values.add(value)
    }
    return values
}

/**
 * The picker's tiles, as the script sends them: one tuple per tile, [server, id, name, flag].
 *
 * The flag is the animated marker for an emoji and the format for a sticker, which is why the caller
 * says which tab these are for.
 */
internal fun expressionsOf(array: JSONArray?, sticker: Boolean): List<Expression> {
    if (array == null) return emptyList()
    val out = ArrayList<Expression>(array.length())
    for (index in 0 until array.length()) {
        val item = array.optJSONArray(index) ?: continue
        val guild = item.optString(0, "")
        val id = item.optString(1, "")
        val name = item.optString(2, "")
        if (id.isEmpty() || name.isEmpty()) continue
        val flag = item.optString(3, "")
        out.add(
            Expression(
                id = id,
                name = name,
                guild = guild,
                sticker = sticker,
                animated = !sticker && flag == "1",
                extension = if (sticker && flag == "gif") "gif" else "png",
            ),
        )
    }
    return out
}

/** Every server the script says he is in, in the order it sent them. */
internal fun guildsOf(array: JSONArray?): List<Guild> {
    if (array == null) return emptyList()
    val out = ArrayList<Guild>(array.length())
    for (index in 0 until array.length()) {
        val item = array.optJSONObject(index) ?: continue
        val id = item.optString("id", "")
        if (id.isEmpty()) continue
        out.add(
            Guild(
                id = id,
                name = item.optString("name", "").ifEmpty { "Server" },
                icon = item.optString("icon", ""),
            ),
        )
    }
    return out
}

/** Pictures the panel draws: fetched once, kept, and handed back on the main thread. */
internal object Pictures {
    // Kept by url with a byte budget: a scroll back up, a tab switch or a second open draws what is
    // already in hand instead of asking the network again. Twenty-four megabytes holds a full grid
    // of emoji and the server icons beside them, which is what he actually looks at.
    private val cache = LruStore<Bitmap>(24 * 1024 * 1024) { it.byteCount }
    private val loading = java.util.Collections.synchronizedSet(HashSet<String>())
    // Six at a time: enough that a screenful arrives together, few enough that the phone's
    // connection is not flooded and the panel stays responsive.
    private val pool = BoundedPool(6)
    private val main = Handler(Looper.getMainLooper())
    // A url that just failed is not asked again for a minute: a broken picture would otherwise be
    // retried three times every time a row scrolled back into view.
    private val failed = java.util.concurrent.ConcurrentHashMap<String, Long>()

    fun cached(url: String): Bitmap? = cache.get(url)

    /** The most downloads that ever ran at once, for the log. */
    val peakDownloads: Int get() = pool.highest

    fun load(url: String, failedNow: (() -> Unit)? = null, ready: (Bitmap) -> Unit) {
        cached(url)?.let {
            ready(it)
            return
        }
        val failedAt = failed[url]
        if (failedAt != null && System.currentTimeMillis() - failedAt < 60_000L) {
            failedNow?.invoke()
            return
        }
        if (!loading.add(url)) return
        pool.submit {
            val bitmap = fetch(url)
            loading.remove(url)
            if (bitmap != null) {
                cache.put(url, bitmap)
                failed.remove(url)
                main.post { ready(bitmap) }
            } else {
                failed[url] = System.currentTimeMillis()
                main.post { failedNow?.invoke() }
            }
        }
    }

    // The same three tries the avatars get: a message picture that was cut off on the way is a
    // blank in the chat, and a chat he reads by sight is no place for a blank.
    private fun fetch(url: String): Bitmap? {
        val bytes = bytes(url) ?: return null
        return try {
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (t: Throwable) {
            null
        }
    }

    /**
     * The picture's own bytes, so a sticker can be read as the animation it is.
     *
     * The still path above decodes whatever the phone decodes, which for an APNG is one frame; the
     * animation has to be walked from the file itself, so the bytes are handed over undecoded.
     */
    internal fun bytes(url: String): ByteArray? {
        for (attempt in 1..3) {
            try {
                val connection = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 8000
                    // A 385KB gif on a phone connection is not an eight second download; the read
                    // timeout is what cut one short on his build.
                    readTimeout = 15000
                    instanceFollowRedirects = true
                    setRequestProperty("Accept", "image/*")
                    setRequestProperty("User-Agent", BROWSER_AGENT)
                    setRequestProperty("Accept-Encoding", "identity")
                }
                val bytes = try {
                    if (connection.responseCode !in 200..299) {
                        null
                    } else {
                        // Read it all, then decode: a stream decoded as it arrives is what turns a
                        // slow or chunked response into "unexpected end of stream".
                        connection.inputStream.use { readAll(it, 8 * 1024 * 1024) }
                    }
                } finally {
                    connection.disconnect()
                }
                if (bytes != null && bytes.isNotEmpty()) return bytes
            } catch (t: Throwable) {
                // A cut-off stream and a dropped connection are both just another try.
            }
            if (attempt < 3) {
                try {
                    Thread.sleep(300L * attempt)
                } catch (t: InterruptedException) {
                    Thread.currentThread().interrupt()
                    break
                }
            }
        }
        return null
    }

    /** A picture decoded somewhere else - a sticker's still frame - kept like any other. */
    internal fun put(url: String, bitmap: Bitmap) {
        cache.put(url, bitmap)
    }
}

/** The panel: who the chat is with, the recent messages, and a field to reply in. */
internal class PanelView(
	context: Context,
	private val onSend: (String) -> Unit,
	/** A tap on a picker tile, as the record the script turns into a send. */
	private val onExpression: (String) -> Unit = {},
	private val onHide: () -> Unit,
	private val onList: () -> Unit = {},
	private val onClose: () -> Unit,
	private val onDrag: (Int, Int) -> Unit = { _, _ -> },
	private val onDragEnd: () -> Unit = {},
	private val onPicture: () -> Unit = {},
	private val onPicker: (String) -> Unit = {},
	private val onFocus: (Boolean) -> Unit = {},
	private var style: PanelStyle = PanelStyle(),
) : LinearLayout(context) {
	private val density = context.resources.displayMetrics.density
	private var title: TextView? = null
	private var face: AvatarView? = null
	private var list: LinearLayout? = null
	private var scroll: ScrollView? = null
	private var field: EditText? = null
	private var send: TextView? = null
	private var lastChat: ChatSnapshot? = null
	private var lastAvatar: Bitmap? = null
	private var avatarCache: Map<String, Bitmap> = emptyMap()
	private var lastMyAvatar: Bitmap? = null
	private var picture: Bitmap? = null
	private var warning: TextView? = null
	private var sendReady = true
	private var decorating = false
	// The field that asked for the keyboard last: the message field, or the picker's search box.
	private var keyboardTarget: TextView? = null

	// A safety net under the drawables' own callbacks: while anything in the panel is moving, the
	// message list is repainted a few times a second, so a frame can never be left painted once.
	/**
	 * The repaint tick.
	 *
	 * It used to invalidate the whole message list and the whole grid twenty-five times a second,
	 * which redrew every visible row - avatars, glass backgrounds and all - for as long as a single
	 * animated emoji was anywhere in the panel. A drawable that moves now repaints its own bounds
	 * through its callback, so this only exists for the animations that have no callback to give
	 * (a strip drawn inside a row that was rebuilt), and it touches nothing when there is nothing to
	 * move.
	 */
	private val motionTick = object : Runnable {
		override fun run() {
			if (Motions.moving <= 0 && Motions.tilesMoving <= 0) return
			// Only the rows that hold a moving picture, and only their own rectangle.
			list?.let { rows ->
				for (index in 0 until rows.childCount) {
					val row = rows.getChildAt(index) as? android.view.ViewGroup ?: continue
					if (holdsMotion(row)) row.invalidate()
				}
			}
			grid?.let { host ->
				for (index in 0 until host.childCount) {
					val line = host.getChildAt(index) as? android.view.ViewGroup ?: continue
					for (cell in 0 until line.childCount) {
						val holder = line.getChildAt(cell) as? FrameLayout ?: continue
						if (tileMotions.containsKey(holder)) holder.invalidate()
					}
				}
			}
			postDelayed(this, 60)
		}
	}

	/** Whether this row holds a drawable that is moving right now. */
	private fun holdsMotion(row: android.view.ViewGroup): Boolean {
		for (index in 0 until row.childCount) {
			val child = row.getChildAt(index)
			if (child is TextView) {
				val text = child.text
				if (text is Spanned) {
					for (span in text.getSpans(0, text.length, ImageSpan::class.java)) {
						if (span.drawable is Stoppable) return true
					}
				}
			}
		}
		return false
	}
	// Pictures that did not load, so one broken url says so once instead of on every rebuild.
	private val pictureFailures = java.util.Collections.synchronizedSet(HashSet<String>())
	// The picker: a card above the field, opened from the smiley button, with a search box, the
	// Emojis / Stickers switch and a six-across grid of the server's own emoji and stickers.
	private var picker: LinearLayout? = null
	private var search: EditText? = null
	private var chips: LinearLayout? = null
	private var grid: LinearLayout? = null

	/** The two tile sizes, in dp: one for the stickers, one for the emojis, each its own. */
	private var stickerTileDp = TILE_DEFAULT_DP
	private var emojiTileDp = TILE_DEFAULT_DP

	/** The size the grid was last built at, so a tile scrolling in asks for its picture at that size. */
	private var tileDpNow = TILE_DEFAULT_DP
	private var gridScroll: ScrollView? = null
	private var pillEmojis: TextView? = null
	private var pillStickers: TextView? = null
	private var smiley: TextView? = null
	private var pickerTab = "emojis"
	// The animation on each tile, so one that scrolls out of sight gives its slot back.
	private val tileMotions = HashMap<View, Drawable>()
	private var pickerEmojis: List<Expression> = emptyList()
	private var pickerStickers: List<Expression> = emptyList()
	private var pickerGuilds: List<Guild> = emptyList()
	private var pickerGuild = ""
	private var gridBuilt = false
	private var listsArrived = false
	private var loading = false
	private var refreshPending = false
	private val iconFailures = HashSet<String>()

	init {
		orientation = VERTICAL
		build()
	}

	/** The pictures the native half has already fetched, by url, so a row can draw its sender. */
	fun setAvatarCache(cache: Map<String, Bitmap>) {
		avatarCache = cache
	}

	/** The background picture behind the panel, or null for none. */
	fun setPicture(bitmap: Bitmap?) {
		picture = bitmap
		(background as? GlassBackground)?.setPicture(bitmap)
	}

	/** A new look from the designer: rebuilt where it stands, keeping the messages it was showing. */
	fun applyStyle(next: PanelStyle) {
		if (next == style) return
		style = next
		build()
		show(lastChat, lastAvatar, lastMyAvatar)
	}

	private fun build() {
		removeAllViews()
		background = GlassBackground(density, style.radiusDp, style.bg, style.border, style.glass, style.dim)
			.also { it.setPicture(picture) }
		setPadding(
			(14 * density).toInt(),
			(12 * density).toInt(),
			(14 * density).toInt(),
			(12 * density).toInt(),
		)

		if (style.showHeader) {
			val header = LinearLayout(context)
			header.orientation = HORIZONTAL
			header.gravity = Gravity.CENTER_VERTICAL

			if (style.showAvatar) {
				val picture = AvatarView(context)
				face = picture
				val faceSize = (34 * density).toInt()
				val params = LayoutParams(faceSize, faceSize)
				params.rightMargin = (10 * density).toInt()
				header.addView(picture, params)
			}

			val name = TextView(context)
			name.setTextColor(style.name)
			name.textSize = style.titleSp
			name.typeface = Typeface.DEFAULT_BOLD
			name.maxLines = 1
			title = name
			header.addView(name, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))

			val chats = TextView(context)
			chats.text = "Chats"
			chats.setTextColor(style.text)
			chats.textSize = 12f
			chats.setPadding(
				(10 * density).toInt(),
				(8 * density).toInt(),
				(10 * density).toInt(),
				(8 * density).toInt(),
			)
			chats.background = GradientDrawable().apply {
				cornerRadius = 12f * density
				setColor(0x33FFFFFF)
			}
			chats.setOnClickListener { onList() }
			val chatsParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
			chatsParams.rightMargin = (6 * density).toInt()
			header.addView(chats, chatsParams)

			if (style.showHide) {
				val hide = TextView(context)
				hide.text = "Hide bubble"
				hide.setTextColor(style.text)
				hide.textSize = 12f
				hide.setPadding(
					(10 * density).toInt(),
					(8 * density).toInt(),
					(10 * density).toInt(),
					(8 * density).toInt(),
				)
				hide.background = GradientDrawable().apply {
					cornerRadius = 12f * density
					setColor(0x33FFFFFF)
				}
				hide.setOnClickListener { onHide() }
				header.addView(hide, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
			}

			if (style.showClose) {
				val close = TextView(context)
				close.text = "\u2715"
				close.setTextColor(style.text)
				close.textSize = 15f
				close.setPadding(
					(12 * density).toInt(),
					(6 * density).toInt(),
					(6 * density).toInt(),
					(6 * density).toInt(),
				)
				close.setOnClickListener { onClose() }
				val closeParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
				closeParams.leftMargin = (8 * density).toInt()
				header.addView(close, closeParams)
			}

			// The header is the panel's handle: press the title or the picture and the whole panel
			// follows the finger. The buttons keep their own taps.
			val slop = ViewConfiguration.get(context).scaledTouchSlop
			var lastX = 0f
			var lastY = 0f
			var dragging = false
			val dragHandle = View.OnTouchListener { _, event ->
				when (event.actionMasked) {
					MotionEvent.ACTION_DOWN -> {
						lastX = event.rawX
						lastY = event.rawY
						dragging = false
						false
					}

					MotionEvent.ACTION_MOVE -> {
						val dx = event.rawX - lastX
						val dy = event.rawY - lastY
						if (!dragging && (kotlin.math.abs(dx) > slop || kotlin.math.abs(dy) > slop)) dragging = true
						if (dragging) {
							onDrag(dx.toInt(), dy.toInt())
							lastX = event.rawX
							lastY = event.rawY
						}
						dragging
					}

					MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
						if (dragging) onDragEnd()
						dragging = false
						dragging
					}

					else -> false
				}
			}

			header.setOnTouchListener(dragHandle)
			name.setOnTouchListener(dragHandle)
			face?.setOnTouchListener(dragHandle)
			header.isClickable = true

			addView(header, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
		}

		val messages = LinearLayout(context)
		messages.orientation = VERTICAL
		list = messages
		val scroller = ScrollView(context)
		scroller.addView(messages)
		scroller.isFillViewport = true
		scroll = scroller
		// A tap on the messages is a tap outside the picker: it puts the card away.
		scroller.setOnClickListener { closePicker() }
		val scrollParams = LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f)
		scrollParams.topMargin = (8 * density).toInt()
		addView(scroller, scrollParams)

		// The picker sits between the messages and the field, the way the approved drawing has it:
		// it takes its room from the message list above it, so nothing is covered up.
		val sheet = buildPicker()
		picker = sheet
		gridBuilt = false
		val sheetParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
		sheetParams.topMargin = (6 * density).toInt()
		addView(sheet, sheetParams)

		val row = LinearLayout(context)
		row.orientation = HORIZONTAL
		row.gravity = Gravity.CENTER_VERTICAL

		val input = EditText(context)
		input.hint = "Message"
		// White text on a white box is what he saw: the ink is chosen against the box's own colour.
		val ink = fieldInk()
		input.setTextColor(ink)
		input.setHintTextColor((ink and 0x00FFFFFF.toInt()) or 0x88000000.toInt())
		input.textSize = style.msgSp
		input.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
		input.imeOptions = EditorInfo.IME_ACTION_SEND
		input.background = GradientDrawable().apply {
			cornerRadius = style.radiusDp * density * 0.6f
			setColor(style.fieldColor)
		}
		input.setPadding(
			(10 * density).toInt(),
			(10 * density).toInt(),
			(10 * density).toInt(),
			(10 * density).toInt(),
		)
		input.setOnEditorActionListener { _, actionId, _ ->
			if (actionId == EditorInfo.IME_ACTION_SEND) {
				submit()
				true
			} else {
				false
			}
		}
		input.setOnTouchListener { _, event ->
			if (event.actionMasked == MotionEvent.ACTION_DOWN) {
				keyboardTarget = input
				onFocus(true)
			}
			false
		}
		input.onFocusChangeListener = View.OnFocusChangeListener { _, hasFocus ->
			// Only give the window back when nothing else in the panel wants the keyboard: the field
			// losing focus to the search box is not the panel being finished with typing.
			if (!hasFocus && !wantsKeyboard()) onFocus(false)
		}
		// A custom emoji in the field is a token, and a token in the box reads as nothing. The
		// characters stay the token (that is what gets sent) while the picture is drawn over them.
		input.addTextChangedListener(object : TextWatcher {
			override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) {}

			override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) {}

			override fun afterTextChanged(text: Editable?) {
				decorateEmoji()
			}
		})
		field = input

		// The field takes the width the buttons leave: the smiley opens the picker, Send sends.
		row.addView(input, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))

		val faces = TextView(context)
		faces.text = "\u263A"
		faces.gravity = Gravity.CENTER
		faces.setTextColor(style.text)
		faces.textSize = 19f
		faces.background = GradientDrawable().apply {
			cornerRadius = 14f * density
			setColor(0xFF35407A.toInt())
		}
		faces.setOnClickListener { togglePicker() }
		smiley = faces
		val facesParams = LayoutParams((38 * density).toInt(), (36 * density).toInt())
		facesParams.leftMargin = (6 * density).toInt()
		facesParams.rightMargin = (6 * density).toInt()
		row.addView(faces, facesParams)

		val button = TextView(context)
		button.text = "Send"
		button.setTextColor(style.sendText)
		button.textSize = style.msgSp
		button.typeface = Typeface.DEFAULT_BOLD
		button.setPadding(
			(16 * density).toInt(),
			(10 * density).toInt(),
			(16 * density).toInt(),
			(10 * density).toInt(),
		)
		button.background = GradientDrawable().apply {
			cornerRadius = 16f * density
			setColor(style.sendColor)
		}
		button.setOnClickListener { submit() }
		send = button
		row.addView(button, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))

		val rowParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
		rowParams.topMargin = (8 * density).toInt()
		addView(row, rowParams)

		val note = TextView(context)
		note.text = "Sending is not available on this build"
		note.setTextColor(0xFFFFB4B4.toInt())
		note.textSize = 11f
		note.visibility = if (sendReady) View.GONE else View.VISIBLE
		warning = note
		val noteParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
		noteParams.topMargin = (6 * density).toInt()
		addView(note, noteParams)
	}

	/**
	 * Draws every custom emoji in the field as its picture, over the token that stays underneath.
	 *
	 * The spans are cleared and rebuilt on each change: the token is what is sent, and an ImageSpan
	 * with that token as its source keeps the text intact. A picture that has not downloaded yet
	 * shows the shortcode, and the field is decorated again when it lands.
	 */
	private fun decorateEmoji() {
		if (decorating) return
		val editable = field?.text ?: return
		decorating = true
		try {
			for (span in editable.getSpans(0, editable.length, ImageSpan::class.java)) {
				editable.removeSpan(span)
			}
			val text = editable.toString()
			if (!text.contains("<:") && !text.contains("/emojis/")) return
			val side = (style.msgSp * density * 1.3f).toInt().coerceIn(14, 48)
			val drawn = ArrayList<Triple<Int, Int, String>>()
			for (match in EMOJI_TOKEN.findAll(text)) {
				drawn.add(Triple(match.range.first, match.range.last + 1, emojiTokenUrl(match.value, match.groupValues[2])))
			}
			for (match in EMOJI_LINK.findAll(text)) {
				val id = match.groupValues[2]
				val extension = match.groupValues[3]
				drawn.add(Triple(match.range.first, match.range.last + 1, "https://cdn.discordapp.com/emojis/$id.$extension?size=48"))
			}
			for ((start, end, url) in drawn) {
				val source = text.substring(start, end)
				// A GIF emoji moves in the field too, the same as in a message.
				val moving = Motions.cached(url)
				if (moving != null) {
					val sized = Sized(moving, side)
					sized.attach(field)
					sized.setBounds(0, 0, side, side)
					sized.setVisible(true, false)
					editable.setSpan(ImageSpan(sized, source), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
					continue
				}
				val bitmap = Pictures.cached(url)
				if (bitmap == null) {
					// The pictures answer on the main thread already, so the field is decorated again
					// as soon as one is in hand.
					Motions.load(url, ready = { _, _ -> decorateEmoji() })
					continue
				}
				val drawable = BitmapDrawable(context.resources, Bitmap.createScaledBitmap(bitmap, side, side, true))
				drawable.setBounds(0, 0, side, side)
				editable.setSpan(ImageSpan(drawable, source), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
			}
		} finally {
			decorating = false
		}
	}

	/**
	 * The colour the message box's own text is drawn in.
	 *
	 * His choice when he has made one; otherwise dark ink on a light box and light ink on a dark one.
	 * A translucent box is read against the panel behind it, which is dark in every theme here.
	 */
	private fun fieldInk(): Int {
		if (style.fieldText != 0) return style.fieldText
		val colour = style.fieldColor
		val alpha = (colour ushr 24) and 0xFF
		val r = (colour ushr 16) and 0xFF
		val g = (colour ushr 8) and 0xFF
		val b = colour and 0xFF
		val luminance = if (alpha < 0x40) 0.12f else (0.299f * r + 0.587f * g + 0.114f * b) / 255f
		return if (luminance > 0.55f) 0xFF111318.toInt() else 0xFFFFFFFF.toInt()
	}

	/**
	 * Gives a line of text a height that fits its glyphs, whatever font the app is wearing.
	 *
	 * The panel's rows are plain Android TextViews, so they take the app's own typeface, and a font
	 * whose ascent and descent are tight draws Arabic ascenders and descenders over the line above
	 * it - which is what the overlapping lines in an Arabic message were. The line height is set
	 * from the text size here instead of being trusted from the font.
	 */
	private fun fitLineHeight(view: TextView) {
		val metrics = view.paint.fontMetrics
		val fontHeight = metrics.descent - metrics.ascent
		val wanted = view.textSize * 1.4f
		view.setLineSpacing((wanted - fontHeight).coerceAtLeast(0f), 1f)
	}

	/** Puts a reply back in the field, after the Send that tapped it left it empty. */
	fun restoreDraft(text: String) {
		val input = field ?: return
		val typed = input.text?.toString().orEmpty()
		input.setText(if (typed.isEmpty()) text else "$text $typed")
		input.setSelection(text.length)
		input.requestFocus()
	}

	/**
	 * Puts a picked emoji into the message he is writing, at the cursor, and brings the keyboard up.
	 *
	 * The text put in is the link shape the panel draws and Discord shows, so what he sees in the
	 * field is what goes out.
	 */
	fun insertExpression(text: String) {
		val input = field ?: return
		val editable = input.text ?: return
		val at = input.selectionStart.coerceIn(0, editable.length)
		editable.insert(at, text)
		input.setSelection((at + text.length).coerceIn(0, editable.length))
		keyboardTarget = input
		onFocus(true)
		decorateEmoji()
		closePicker()
	}

	/** A line under the field: why a message did not go, for instance. Empty hides it again. */
	fun setNote(text: String) {
		val line = warning ?: return
		if (text.isEmpty()) {
			line.text = if (sendReady) "" else "Sending is not available on this build"
			line.visibility = if (sendReady) View.GONE else View.VISIBLE
			return
		}
		line.text = text
		line.visibility = View.VISIBLE
	}

	/**
	 * The window is focusable again: take the field that asked for the keyboard and bring it up.
	 *
	 * It used to take the message field every time, which is why tapping the picker's search box
	 * closed the keyboard at once: the search box asked, the message field grabbed the focus, the
	 * search box reported losing it, and the panel handed the window back to the app.
	 */
	fun takeKeyboard() {
		val input = keyboardTarget ?: field ?: return
		input.requestFocus()
		input.postDelayed({
			val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
			imm?.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT)
		}, 80)
	}

	/** Let every field go, so the window can go back to never holding focus. */
	fun dropKeyboard() {
		val input = keyboardTarget ?: field ?: return
		val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
		imm?.hideSoftInputFromWindow(input.windowToken, 0)
		input.clearFocus()
		field?.clearFocus()
		search?.clearFocus()
		keyboardTarget = null
	}

	/** Whether a field in this panel is holding the keyboard right now. */
	private fun wantsKeyboard(): Boolean =
		field?.hasFocus() == true || search?.hasFocus() == true

	override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
		super.onWindowFocusChanged(hasWindowFocus)
		if (!hasWindowFocus) onFocus(false)
	}

	/** The script's answer on whether a reply has a route on this build. */
	fun setSendAvailable(value: Boolean) {
		sendReady = value
		warning?.visibility = if (value) View.GONE else View.VISIBLE
	}

	/** A dp value in pixels. */
	private fun dp(value: Number): Int = (value.toFloat() * density).toInt()

	/**
	 * The two tile sizes, in dp, as the settings page sets them.
	 *
	 * A size is taken at once, not on the next open, so a grid already on screen grows where it
	 * stands: the tiles are rebuilt and the scroller is measured again, because how many fit on a
	 * line follows the size.
	 */
	fun setTileSizes(stickerDp: Int, emojiDp: Int) {
		val nextSticker = stickerDp.coerceIn(TILE_MIN_DP, TILE_MAX_DP)
		val nextEmoji = emojiDp.coerceIn(TILE_MIN_DP, TILE_MAX_DP)
		if (nextSticker == stickerTileDp && nextEmoji == emojiTileDp) return
		stickerTileDp = nextSticker
		emojiTileDp = nextEmoji
		if (gridBuilt) fillGrid()
	}

	/**
	 * The pixels a tile's picture is decoded at.
	 *
	 * A decoded sticker is drawn at twice its decoded size (see Motion), so half the tile's own
	 * pixels is the size it is drawn at. It never goes below 48, and a bigger tile gets a bigger
	 * strip rather than a soft one.
	 */
	private fun tileDecodeSide(): Int = ((tileDpNow * density) / 2f).toInt().coerceIn(48, 120)

	/**
	 * The picker: a search box, the Emojis / Stickers switch, and a six-across grid of tiles.
	 *
	 * Nothing in it is filled in until the sheet is opened, and the grid is rebuilt only when it is
	 * opened, when the tab or the search changes, or when the script sends a new list - so a hundred
	 * pictures are not rebuilt every time a message arrives.
	 */
	private fun buildPicker(): LinearLayout {
		val sheet = LinearLayout(context)
		sheet.orientation = VERTICAL
		sheet.visibility = View.GONE

		val card = LinearLayout(context)
		card.orientation = VERTICAL
		card.background = GradientDrawable().apply {
			cornerRadius = 18f * density
			setColor(0xF21A1B1F.toInt())
			setStroke(dp(1), 0x33FFFFFF)
		}
		card.setPadding(dp(8), dp(8), dp(8), dp(6))

		val box = EditText(context)
		box.hint = "Search"
		box.setTextColor(style.text)
		box.setHintTextColor(0x77FFFFFF)
		box.textSize = 12f
		box.inputType = InputType.TYPE_CLASS_TEXT
		box.background = GradientDrawable().apply {
			cornerRadius = 12f * density
			setColor(0x1FFFFFFF)
		}
		box.setPadding(dp(10), dp(4), dp(10), dp(4))
		box.addTextChangedListener(object : TextWatcher {
			override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) {}

			override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) {}

			override fun afterTextChanged(text: Editable?) {
				fillGrid()
			}
		})
		box.setOnTouchListener { _, event ->
			if (event.actionMasked == MotionEvent.ACTION_DOWN) {
				keyboardTarget = box
				onFocus(true)
			}
			false
		}
		box.onFocusChangeListener = View.OnFocusChangeListener { _, hasFocus ->
			if (!hasFocus && !wantsKeyboard()) onFocus(false)
		}
		search = box

		// The search box and the X share a line: the X closes the card, the same as tapping outside.
		val top = LinearLayout(context)
		top.orientation = HORIZONTAL
		top.gravity = Gravity.CENTER_VERTICAL
		top.addView(box, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
		val shut = TextView(context)
		shut.text = "\u2715"
		shut.gravity = Gravity.CENTER
		shut.setTextColor(0xCCFFFFFF.toInt())
		shut.textSize = 14f
		shut.setPadding(dp(8), dp(6), dp(4), dp(6))
		shut.setOnClickListener { closePicker() }
		val shutParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
		shutParams.leftMargin = dp(4)
		top.addView(shut, shutParams)
		card.addView(top, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))

		// The switch: one pill, two halves, the chosen half lit.
		val holder = LinearLayout(context)
		holder.orientation = HORIZONTAL
		holder.background = GradientDrawable().apply {
			cornerRadius = 999f
			setColor(0x22FFFFFF)
		}
		val emojis = pillButton("Emojis")
		val stickers = pillButton("Stickers")
		emojis.setOnClickListener {
			pickerTab = "emojis"
			paintPills()
			fillGrid()
			onPicker("emojis")
		}
		stickers.setOnClickListener {
			pickerTab = "stickers"
			paintPills()
			fillGrid()
			// The sticker list is only ever built when this tab is opened.
			onPicker("stickers")
		}
		pillEmojis = emojis
		pillStickers = stickers
		holder.addView(emojis, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
		holder.addView(stickers, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
		val holderParams = LayoutParams(dp(136), LayoutParams.WRAP_CONTENT)
		holderParams.gravity = Gravity.CENTER_HORIZONTAL
		holderParams.topMargin = dp(5)
		card.addView(holder, holderParams)

		// The server filter: All, then every server he is in, scrolling sideways.
		val filters = HorizontalScrollView(context)
		filters.isHorizontalScrollBarEnabled = false
		val row = LinearLayout(context)
		row.orientation = HORIZONTAL
		filters.addView(row, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
		chips = row
		val filtersParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
		filtersParams.topMargin = dp(5)
		card.addView(filters, filtersParams)

		val scroller = ScrollView(context)
		val tiles = LinearLayout(context)
		tiles.orientation = VERTICAL
		scroller.addView(tiles)
		grid = tiles
		gridScroll = scroller
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
			scroller.setOnScrollChangeListener { _, _, _, _, _ -> loadVisibleTiles() }
		}
		// Two rows of tiles, the height the approved drawing gives the grid; the rest scroll.
		val scrollerParams = LayoutParams(LayoutParams.MATCH_PARENT, dp(68))
		scrollerParams.topMargin = dp(5)
		card.addView(scroller, scrollerParams)

		val caption = TextView(context)
		caption.text = "tap to send"
		caption.gravity = Gravity.CENTER
		caption.setTextColor(0x77FFFFFF)
		caption.textSize = 11f
		val captionParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
		captionParams.topMargin = dp(3)
		card.addView(caption, captionParams)

		sheet.addView(card, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
		paintPills()
		return sheet
	}

	private fun pillButton(label: String): TextView {
		val view = TextView(context)
		view.text = label
		view.gravity = Gravity.CENTER
		view.textSize = 12f
		view.typeface = Typeface.DEFAULT_BOLD
		view.setPadding(0, dp(5), 0, dp(5))
		return view
	}

	private fun paintPills() {
		val emojis = pickerTab == "emojis"
		pillEmojis?.let {
			it.background = GradientDrawable().apply {
				cornerRadius = 999f
				setColor(if (emojis) 0x4DFFFFFF else 0x00000000)
			}
			it.setTextColor(if (emojis) 0xFFFFFFFF.toInt() else 0x99FFFFFF.toInt())
		}
		pillStickers?.let {
			it.background = GradientDrawable().apply {
				cornerRadius = 999f
				setColor(if (emojis) 0x00000000 else 0x4DFFFFFF)
			}
			it.setTextColor(if (emojis) 0x99FFFFFF.toInt() else 0xFFFFFFFF.toInt())
		}
	}

	/** A new list from the script, or the same one again. */
	fun setExpressions(
		emojis: List<Expression>,
		stickers: List<Expression>,
		guilds: List<Guild>,
		loadingNow: Boolean = false,
	) {
		listsArrived = true
		if (emojis == pickerEmojis && stickers == pickerStickers && guilds == pickerGuilds && loadingNow == loading) return
		pickerEmojis = emojis
		pickerStickers = stickers
		pickerGuilds = guilds
		loading = loadingNow
		if (pickerGuild.isNotEmpty() && guilds.none { it.id == pickerGuild }) pickerGuild = ""
		// The lists arrive in batches, so a rebuild per batch would rebuild the grid a dozen times
		// in a row: one rebuild at a time is enough to watch them fill in.
		if (gridBuilt && !refreshPending) {
			refreshPending = true
			postDelayed({
				refreshPending = false
				fillGrid()
			}, 200)
		}
	}

	private fun togglePicker() {
		val sheet = picker ?: return
		if (sheet.visibility == View.VISIBLE) closePicker() else openPicker()
	}

	private fun openPicker() {
		val sheet = picker ?: return
		if (!gridBuilt) {
			gridBuilt = true
			paintPills()
			fillGrid()
		}
		// The lists are the script's to build: this asks for the tab on screen, and they arrive in
		// batches on their own push if what is held is empty or stale. Asking is free - the script
		// reads the number out of the state it already asks for.
		onPicker(pickerTab)
		// The keyboard would sit on top of the sheet, so it goes before the sheet comes up.
		dropKeyboard()
		sheet.visibility = View.VISIBLE
		sheet.post {
			sheet.translationY = sheet.height.toFloat()
			sheet.alpha = 0.6f
			sheet.animate().translationY(0f).alpha(1f).setDuration(170).start()
		}
	}

	private fun closePicker() {
		val sheet = picker ?: return
		if (sheet.visibility != View.VISIBLE) return
		sheet.animate()
			.translationY(sheet.height.toFloat())
			.alpha(0.4f)
			.setDuration(130)
			.withEndAction {
				sheet.visibility = View.GONE
				sheet.translationY = 0f
				sheet.alpha = 1f
			}
			.start()
	}

	/** The filter row for the tab on screen: All, then every server, with how much each holds. */
	private fun paintChips() {
		val row = chips ?: return
		row.removeAllViews()
		val all = if (pickerTab == "stickers") pickerStickers else pickerEmojis
		for (choice in guildChips(all, pickerGuilds)) {
			val picked = choice.id == pickerGuild
			val chip = LinearLayout(context)
			chip.orientation = HORIZONTAL
			chip.gravity = Gravity.CENTER_VERTICAL
			chip.setPadding(dp(5), dp(2), dp(9), dp(2))
			chip.background = GradientDrawable().apply {
				cornerRadius = 999f
				setColor(if (picked) 0x66FFFFFF else 0x22FFFFFF)
			}

			// The server's own picture, or its initial in the same circle, so the row does not jump.
			val face = AvatarView(context)
			face.setLabel(initialsOf(choice.name))
			loadGuildIcon(choice.icon, face)
			chip.addView(face, LayoutParams(dp(14), dp(14)))

			val label = TextView(context)
			label.text = if (choice.id.isEmpty()) choice.name else "${choice.name}  ${choice.count}"
			label.textSize = 11f
			label.maxLines = 1
			label.setTextColor(if (picked) 0xFFFFFFFF.toInt() else 0xCCFFFFFF.toInt())
			val labelParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
			labelParams.leftMargin = dp(5)
			chip.addView(label, labelParams)

			chip.setOnClickListener {
				pickerGuild = choice.id
				paintChips()
				fillGrid()
			}
			val params = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
			params.rightMargin = dp(6)
			row.addView(chip, params)
		}
	}

	/** The grid for the tab, the server and the search as they are right now. */
	private fun fillGrid() {
		val host = grid ?: return
		// The tiles about to go are the only thing keeping their animations alive.
		for (running in tileMotions.values) running.setVisible(false, false)
		tileMotions.clear()
		host.removeAllViews()
		paintChips()
		val query = search?.text?.toString()?.trim().orEmpty()
		val all = if (pickerTab == "stickers") pickerStickers else pickerEmojis
		val shown = shownExpressions(all, pickerGuild, query)
		if (shown.isEmpty()) {
			val empty = TextView(context)
			empty.text = when {
				all.isEmpty() && !listsArrived -> "Loading from your servers\u2026"
				all.isEmpty() -> "Nothing from your servers yet"
				pickerGuild.isNotEmpty() -> "Nothing in this server"
				else -> "Nothing matches"
			}
			empty.setTextColor(0x88FFFFFF.toInt())
			empty.textSize = 12f
			empty.gravity = Gravity.CENTER
			host.addView(empty, LayoutParams(LayoutParams.MATCH_PARENT, dp(60)))
			return
		}
		// The size this tab's tiles are drawn at, and how many of them fit on a line: a bigger tile
		// takes a wider share, so the pictures really grow instead of being squeezed back into six
		// fixed columns.
		val sizeDp = if (pickerTab == "stickers") stickerTileDp else emojiTileDp
		tileDpNow = sizeDp
		// The panel pads itself 14dp a side and the card 8dp a side, so the grid's own room is the
		// panel's width less 44dp until it has been measured once.
		val roomDp = if (host.width > 0) {
			(host.width / density).toInt()
		} else {
			(style.widthDp.toInt() - 44).coerceAtLeast(120)
		}
		val columns = pickerColumns(sizeDp, roomDp)
		// Two rows of this size, so a taller tile is not cut off at the bottom of the grid.
		gridScroll?.let { scroller ->
			val params = scroller.layoutParams
			if (params != null && params.height != dp(sizeDp * 2)) {
				params.height = dp(sizeDp * 2)
				scroller.layoutParams = params
			}
		}
		// Grouped by server in the All view, so a tile says where it comes from; a server he has
		// narrowed to needs no header, because every tile in the grid is that server's.
		for (group in pickerGroups(all, pickerGuilds, pickerGuild, query)) {
			if (pickerGuild.isEmpty()) {
				host.addView(groupHeader(group), LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
			}
			var line: LinearLayout? = null
			for ((index, item) in group.tiles.withIndex()) {
				if (index % columns == 0) {
					val next = LinearLayout(context)
					next.orientation = HORIZONTAL
					host.addView(next, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
					line = next
				}
				line?.addView(tile(item, sizeDp), LayoutParams(0, dp(sizeDp), 1f))
			}
		}
		if (loading) {
			val more = TextView(context)
			more.text = "Loading the rest\u2026"
			more.gravity = Gravity.CENTER
			more.setTextColor(0x77FFFFFF.toInt())
			more.textSize = 11f
			host.addView(more, LayoutParams(LayoutParams.MATCH_PARENT, dp(26)))
		}
		host.post { loadVisibleTiles() }
	}

	/** A server's picture, fetched once and kept. */
	private fun loadGuildIcon(url: String, view: AvatarView) {
		if (url.isEmpty()) return
		val ready = Pictures.cached(url)
		if (ready != null) {
			view.setPicture(ready)
			return
		}
		Pictures.load(
			url,
			failedNow = {
				// The circle keeps its initial, and the log says which picture did not come.
				if (iconFailures.add(url)) Overlay.note("a server icon did not load: ${hostOf(url)}")
			},
		) { bitmap -> view.setPicture(bitmap) }
	}

	/** The line above a server's run of tiles in the All view: its picture, its name, its count. */
	private fun groupHeader(group: PickerGroup): View {
		val row = LinearLayout(context)
		row.orientation = HORIZONTAL
		row.gravity = Gravity.CENTER_VERTICAL
		row.setPadding(dp(2), dp(5), dp(2), dp(1))

		val face = AvatarView(context)
		face.setLabel(initialsOf(group.name))
		loadGuildIcon(group.icon, face)
		row.addView(face, LayoutParams(dp(16), dp(16)))

		val name = TextView(context)
		name.text = group.name
		name.setTextColor(0xAAFFFFFF.toInt())
		name.textSize = 11f
		name.typeface = Typeface.DEFAULT_BOLD
		name.maxLines = 1
		val nameParams = LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
		nameParams.leftMargin = dp(6)
		row.addView(name, nameParams)

		val count = TextView(context)
		count.text = group.count.toString()
		count.setTextColor(0x77FFFFFF.toInt())
		count.textSize = 11f
		row.addView(count, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
		return row
	}

	/**
	 * Fetches the pictures for the rows on screen, and the row either side of them.
	 *
	 * Every tile keeps the url it wants in its tag, so a row that scrolls in asks for its pictures
	 * then and a row that scrolls away costs nothing.
	 */
	private fun loadVisibleTiles() {
		val host = grid ?: return
		val scroller = gridScroll ?: return
		// The grid's own animations need the repaint tick running, and the picker can be opened
		// long after the last message rebuild.
		removeCallbacks(motionTick)
		postDelayed(motionTick, 40)
		val top = scroller.scrollY
		val bottom = top + scroller.height

		// Which tiles are on screen, or a row away from it: a small scroll finds its pictures ready,
		// and anything further gives its animation slot back.
		val near = ArrayList<FrameLayout>()
		for (index in 0 until host.childCount) {
			val line = host.getChildAt(index) as? LinearLayout ?: continue
			if (line.bottom < top - line.height || line.top > bottom + line.height) {
				for (cell in 0 until line.childCount) {
					val holder = line.getChildAt(cell) as? FrameLayout ?: continue
					tileMotions[holder]?.setVisible(false, false)
				}
				continue
			}
			for (cell in 0 until line.childCount) {
				(line.getChildAt(cell) as? FrameLayout)?.let { near.add(it) }
			}
		}
		// The room is what is on screen, so a full grid moves and nothing is left waiting for a slot
		// that a tile scrolled out of sight would never give back.
		Motions.tileRoom(near.size)

		for (holder in near) {
			val picture = holder.getChildAt(0) as? ImageView ?: continue
			val running = tileMotions[holder]
			if (running != null) {
				running.setVisible(true, false)
				continue
			}

			val url = holder.tag as? String ?: continue
			if (url.isEmpty() || picture.tag == "asked") continue
			picture.tag = "asked"
			val moving = Motions.cached(url, tile = true, side = tileDecodeSide())
			if (moving != null) {
				picture.setImageDrawable(moving)
				(moving as? Attachable)?.attach(picture)
				tileMotions[holder] = moving
				continue
			}
			val ready = Pictures.cached(url)
			if (ready != null) {
				picture.setImageBitmap(ready)
				continue
			}
			Motions.load(
				url,
				ready = { motion, bitmap ->
					if (motion != null) {
						picture.setImageDrawable(motion)
						(motion as? Attachable)?.attach(picture)
						tileMotions[holder] = motion
					} else if (bitmap != null) {
						picture.setImageBitmap(bitmap)
					}
					picture.requestLayout()
				},
				tile = true,
				side = tileDecodeSide(),
			)
		}
	}

	/**
	 * One tile: the picture, a ring while the finger is on it, and the tap that sends it.
	 *
	 * A tile sends at once, with no draft step, so the ring is only the finger's answer and the
	 * sheet closes on the way out.
	 */
	private fun tile(item: Expression, sizeDp: Int): View {
		val holder = FrameLayout(context)
		// The picture keeps the same share of the tile at every size, so a bigger tile is a bigger
		// sticker and not the same one with more room around it.
		val inset = (sizeDp * 0.17f).toInt().coerceAtLeast(4)
		val plain = GradientDrawable().apply {
			cornerRadius = 12f * density
			// A quiet square, so a tile whose picture is still coming looks like a tile and not
			// like a hole in the grid.
			setColor(0x14FFFFFF)
		}
		val ring = GradientDrawable().apply {
			cornerRadius = 12f * density
			setColor(0x33FFFFFF)
			setStroke(dp(2), 0xFF5865F2.toInt())
		}
		holder.background = plain

		val picture = ImageView(context)
		picture.scaleType = ImageView.ScaleType.FIT_CENTER
		picture.setPadding(dp(inset), dp(inset), dp(inset), dp(inset))
		holder.addView(
			picture,
			FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT),
		)

		// The picture is fetched when the row scrolls into view, not when the grid is built: a
		// server with two hundred emoji would otherwise ask the network for all of them at once.
		holder.tag = item.pictureAt((sizeDp * density).toInt())

		holder.setOnTouchListener { _, event ->
			when (event.actionMasked) {
				MotionEvent.ACTION_DOWN -> holder.background = ring
				MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> holder.background = plain
			}
			false
		}
		holder.setOnClickListener {
			if (item.sticker) {
				// A sticker is the message: it goes the moment it is tapped.
				// The send record is made here, on the tap, rather than for every tile in every server.
				closePicker()
				onExpression(item.pickedRecord())
			} else {
				// An emoji is part of a sentence, so it goes into the field he is typing in and he
				// sends it himself, with whatever he writes around it.
				insertExpression(item.sendText())
			}
		}
		return holder
	}

	private fun submit() {
		val text = field?.text?.toString()?.trim().orEmpty()
		if (text.isEmpty()) return
		field?.setText("")
		onSend(text)
	}

	/**
	 * The message text: @mentions coloured, and custom emoji drawn as their pictures.
	 *
	 * A custom emoji reaches the panel in one of two shapes. The script sends the ones it recognised
	 * as an invisible placeholder with the picture beside it, and anything it did not - his own
	 * replies from the panel, and any message it passed through untouched - arrives as Discord's own
	 * `<:name:id>` token, which used to be printed as raw text. Both are drawn the same way here, and
	 * the shortcode stands in until the picture lands, so a line never shows a token.
	 */
	private fun bodyText(view: TextView, text: String, emojis: List<String>): CharSequence {
		if (!text.contains("@") && !text.contains('\uFFFC') && !text.contains("<:")) return text

		val span = SpannableStringBuilder()
		val pictures = ArrayList<Triple<Int, Int, String>>()
		var at = 0
		var placeholder = 0
		while (at < text.length) {
			val match = EMOJI_TOKEN.find(text, at)?.takeIf { it.range.first == at }
			when {
				match != null -> {
					val name = match.groupValues[1]
					val id = match.groupValues[2]
					val start = span.length
					span.append(':').append(name).append(':')
					pictures.add(Triple(start, span.length, emojiTokenUrl(match.value, id)))
					at = match.range.last + 1
				}

				text[at] == '\uFFFC' -> {
					val url = emojis.getOrNull(placeholder)
					placeholder += 1
					val start = span.length
					span.append('\uFFFC')
					if (url != null) pictures.add(Triple(start, span.length, url))
					at += 1
				}

				else -> {
					span.append(text[at])
					at += 1
				}
			}
		}

		for (match in MENTION.findAll(span)) {
			span.setSpan(
				ForegroundColorSpan(0x8EA1FF.toInt() or 0xFF000000.toInt()),
				match.range.first,
				match.range.last + 1,
				Spannable.SPAN_EXCLUSIVE_EXCLUSIVE,
			)
		}

		val side = (style.msgSp * density * 1.35f).toInt().coerceIn(14, 64)
		for ((start, end, url) in pictures) {
			// An animated emoji is a GIF, and a Bitmap of one is a single frame - which is exactly
			// what "it does not animate" looked like. The animation is asked for first, and the span
			// is given the row as its callback so every new frame redraws the text it sits in.
			val moving = Motions.cached(url)
			Motions.tell(
				"emoji:$url",
				"emoji ${Motions.short(url)}: " +
					(if (moving != null) "animated drawable" else if (Pictures.cached(url) != null) "still bitmap" else "asked for") +
					" at ${side}px",
			)
			if (moving != null) {
				val sized = Sized(moving, side)
				// The callback is what carries each frame into the text it is drawn in.
				sized.attach(view)
				sized.setBounds(0, 0, side, side)
				// Nothing in a line of text ever calls setVisible on a span's drawable, so the
				// animation is started here; the panel stops them all before it rebuilds its rows.
				sized.setVisible(true, false)
				span.setSpan(ImageSpan(sized), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
				continue
			}
			val bitmap = Pictures.cached(url)
			if (bitmap == null) {
				// The shortcode shows until it lands, and the row is redrawn when it does.
				// A picture that does not come leaves the shortcode showing; asking for a rebuild
				// here would ask again, and the panel would rebuild itself in a loop.
				Motions.load(url, ready = { _, _ -> onPicture() })
				continue
			}
			val drawable = BitmapDrawable(context.resources, Bitmap.createScaledBitmap(bitmap, side, side, true))
			drawable.setBounds(0, 0, side, side)
			span.setSpan(ImageSpan(drawable), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
		}
		return span
	}

	/**
	 * The pictures a message carries (a sticker, a GIF, a posted image): drawn under its text, at a
	 * sensible height, fetched lazily and kept, so a hundred rows do not all download at once.
	 */
	private fun addPictures(parent: LinearLayout, images: List<String>) {
		for (url in images.take(3)) {
			val picture = ImageView(context)
			picture.adjustViewBounds = true
			picture.scaleType = ImageView.ScaleType.FIT_CENTER
			picture.maxHeight = (120 * density).toInt()
			picture.maxWidth = (style.widthDp * density * 0.62f).toInt()
			val params = LinearLayout.LayoutParams(
				LinearLayout.LayoutParams.WRAP_CONTENT,
				LinearLayout.LayoutParams.WRAP_CONTENT,
			)
			params.topMargin = (3 * density).toInt()
			parent.addView(picture, params)

			// A quiet tile holds the picture's place until it lands. Without it a message that is only
			// a sticker - no text of its own - is a blank row with a gap in it, which is exactly what a
			// sticker looked like in the panel.
			val waiting = (96 * density).toInt()
			picture.minimumWidth = waiting
			picture.minimumHeight = waiting
			picture.background = GradientDrawable().apply {
				cornerRadius = 10f * density
				setColor(0x14FFFFFF)
			}
			val landed = {
				picture.minimumWidth = 0
				picture.minimumHeight = 0
				picture.background = null
				picture.requestLayout()
			}

			val still = Pictures.cached(url)
			if (still != null) {
				picture.setImageBitmap(still)
				landed()
				continue
			}
			// A sticker is an APNG, which this phone cannot play on its own: the frames are decoded
			// beside the still picture and drawn from the clock, so it moves instead of standing still.
			val moving = Motions.cached(url)
			Motions.tell(
				"picture:$url",
				"picture ${Motions.short(url)}: " +
					(if (moving != null) "animated drawable" else "still bitmap"),
			)
			if (moving != null) {
				picture.setImageDrawable(moving)
				// An ImageView gives its drawable a callback, but the animation inside the wrapper
				// needs that callback itself or no frame ever reaches the screen.
				(moving as? Attachable)?.attach(picture)
				landed()
				continue
			}
			Motions.load(
				url,
				ready = { motion, bitmap ->
					if (motion != null) {
						picture.setImageDrawable(motion)
						(motion as? Attachable)?.attach(picture)
					} else if (bitmap != null) {
						picture.setImageBitmap(bitmap)
					}
					landed()
				},
				failedNow = {
					if (pictureFailures.add(url)) {
						Overlay.note("a message picture did not load: ${hostOf(url)}")
					}
				},
			)
		}
	}

	fun show(chat: ChatSnapshot?, avatar: Bitmap?, myAvatar: Bitmap? = null) {
		// The rows about to be thrown away are the only thing keeping their animations alive.
		Motions.haltAll()
		removeCallbacks(motionTick)
		// Read before the list is rebuilt, because the rebuild loses the scroll position either way.
		val wasAtBottom = scroll?.let { !it.canScrollVertically(1) } ?: true
		val previousChannel = lastChat?.channelId ?: ""
		lastMyAvatar = myAvatar ?: lastMyAvatar
		lastChat = chat
		lastAvatar = avatar ?: lastAvatar
		title?.text = chat?.channelName?.takeIf { it.isNotEmpty() } ?: "No chat yet"
		face?.setPicture(lastAvatar)
		val messages = list ?: return
		messages.removeAllViews()

		if (chat == null || chat.messages.isEmpty()) {
			val empty = TextView(context)
			empty.text = "No messages yet."
			empty.setTextColor(style.other)
			empty.textSize = style.msgSp
			messages.addView(empty)
		} else {
			for (message in chat.messages) {
				// System entries (a call, a pin, someone added to the group) are one muted line across
				// the panel: no author line, no bubble, never a blank row.
				if (message.system) {
					val line = TextView(context)
					line.text = message.text
					line.setTextColor(fade(style.other, 0.72f))
					line.textSize = (style.msgSp - 1f).coerceAtLeast(9f)
					line.gravity = Gravity.CENTER
					fitLineHeight(line)
					line.setPadding(
						(6 * density).toInt(),
						(2 * density).toInt(),
						(6 * density).toInt(),
						(2 * density).toInt(),
					)
					val params = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
					params.topMargin = (style.gapDp * density).toInt()
					messages.addView(line, params)
					continue
				}
				val nameColour = if (message.mine) style.nameMine else style.nameOther
				val bodyColour = if (message.mine) style.mine else style.other
				val who = if (message.mine) "You" else message.author
				if (style.avatarBeside) {
					val line = LinearLayout(context)
					line.orientation = LinearLayout.HORIZONTAL
					val side = (22 * density).toInt()
					val picture = AvatarView(context)
					val sender = if (message.mine) myAvatar else avatarCache[message.avatarUrl] ?: lastAvatar
					picture.setPicture(sender)
					val params = LayoutParams(side, side)
					params.rightMargin = (8 * density).toInt()
					line.addView(picture, params)
					val text = LinearLayout(context)
					text.orientation = LinearLayout.VERTICAL
					val nameLine = TextView(context)
					nameLine.text = who
					nameLine.setTextColor(nameColour)
					nameLine.textSize = style.nameSp
					fitLineHeight(nameLine)
					text.addView(nameLine)
					// A row that is only a picture - a sticker, a posted image - keeps its line out of
					// the way: the picture stands on its own instead of sitting under an empty line.
					if (message.text.isNotBlank() || message.emojis.isNotEmpty()) {
						val bodyLine = TextView(context)
						bodyLine.text = bodyText(bodyLine, message.text, message.emojis)
						bodyLine.setTextColor(bodyColour)
						bodyLine.textSize = style.msgSp
						fitLineHeight(bodyLine)
						text.addView(bodyLine)
					}
					addPictures(text, message.images)
					line.addView(text, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
					val rowParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
					rowParams.topMargin = (style.gapDp * density).toInt()
					messages.addView(line, rowParams)
				} else {
					val block = LinearLayout(context)
					block.orientation = LinearLayout.VERTICAL
					val nameLine = TextView(context)
					nameLine.text = who
					nameLine.setTextColor(nameColour)
					nameLine.textSize = style.nameSp
					fitLineHeight(nameLine)
					block.addView(nameLine)
					if (message.text.isNotBlank() || message.emojis.isNotEmpty()) {
						val bodyLine = TextView(context)
						bodyLine.text = bodyText(bodyLine, message.text, message.emojis)
						bodyLine.setTextColor(bodyColour)
						bodyLine.textSize = style.msgSp
						fitLineHeight(bodyLine)
						block.addView(bodyLine)
					}
					addPictures(block, message.images)
					val params = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
					params.topMargin = (style.gapDp * density).toInt()
					messages.addView(block, params)
				}
			}
		}

		postDelayed(motionTick, 40)

		// Follow the newest message only when he was already at the bottom, or when the panel moved to
		// another chat. A rebuild for a style change or a picture landing must not pull him off the
		// older messages he was reading.
		if (wasAtBottom || previousChannel != (chat?.channelId ?: "")) {
			post { scroll?.fullScroll(View.FOCUS_DOWN) }
		}
	}
}

/**
 * The panel's skin: smoked glass, not a flat card.
 *
 * A dark scrim keeps the text readable over whatever app is behind it, a soft white gradient gives
 * the pane its body, and a bright top edge with a fading border gives it an edge, so it reads as a
 * sheet of glass even where the system will not blur what is behind the window.
 */
internal class GlassBackground(
    private val density: Float,
    private val radiusDp: Float,
    private val bgColor: Int = 0x8C101114.toInt(),
    private val borderColor: Int = 0x8CFFFFFF.toInt(),
    private val glass: Boolean = true,
    private val panelDim: Int = 0,
) : Drawable() {
    private val scrim = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = bgColor }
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
    private val picturePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { isFilterBitmap = true }
    private val dimPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val clipPath = android.graphics.Path()
    private var picture: Bitmap? = null

    /** The background picture, drawn under the glass and dimmed by its own setting. */
    fun setPicture(bitmap: Bitmap?) {
        picture = bitmap
        invalidateSelf()
    }

    override fun draw(canvas: Canvas) {
        val width = bounds.width().toFloat()
        val height = bounds.height().toFloat()
        val radius = radiusDp * density
        val half = edge.strokeWidth / 2f
        rect.set(half, half, width - half, height - half)

        val image = picture
        if (image != null) {
            clipPath.reset()
            clipPath.addRoundRect(rect, radius, radius, android.graphics.Path.Direction.CW)
            canvas.save()
            canvas.clipPath(clipPath)
            val source = Rect(0, 0, image.width, image.height)
            canvas.drawBitmap(image, source, rect, picturePaint)
            val dim = (panelDim * 255 / 100).coerceIn(0, 255)
            if (dim > 0) {
                dimPaint.color = Color.argb(dim, 0, 0, 0)
                canvas.drawRect(rect, dimPaint)
            }
            canvas.restore()
        }

        canvas.drawRoundRect(rect, radius, radius, scrim)

        if (glass) {
            body.shader = LinearGradient(
                0f, 0f, 0f, height,
                intArrayOf(0x33FFFFFF, 0x14FFFFFF, 0x0AFFFFFF),
                floatArrayOf(0f, 0.55f, 1f),
                Shader.TileMode.CLAMP,
            )
            canvas.drawRoundRect(rect, radius, radius, body)
            body.shader = null
        }

        edge.color = borderColor
        canvas.drawRoundRect(rect, radius, radius, edge)
        edge.color = Color.WHITE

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
    private var label: String = ""
    private val letter = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        textAlign = Paint.Align.CENTER
    }

    fun setPicture(bitmap: Bitmap?) {
        picture = bitmap
        invalidate()
    }

    /** One letter to stand for a server that has no picture, so the circle is never blank. */
    fun setLabel(text: String) {
        label = text
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val width = width.toFloat()
        val height = height.toFloat()
        rect.set(0f, 0f, width, height)
        val current = picture
        // The blurple disc is the stand-in for a picture, not a backdrop for one. Painted under a
        // picture it showed through every transparent part of it, so a cut-out icon read as a blue
        // circle with the artwork on top.
        if (current == null) canvas.drawOval(rect, fallback)

        clip.reset()
        clip.addOval(rect, Path.Direction.CW)
        canvas.save()
        canvas.clipPath(clip)
        if (current != null) {
            val source = Rect(0, 0, current.width, current.height)
            canvas.drawBitmap(current, source, rect, paint)
        } else if (label.isNotEmpty()) {
            letter.textSize = height * 0.46f
            val baseline = height / 2f - (letter.descent() + letter.ascent()) / 2f
            canvas.drawText(label, width / 2f, baseline, letter)
        } else {
            canvas.drawCircle(width / 2f, height * 0.38f, width * 0.16f, fallbackMark)
            canvas.drawOval(RectF(width * 0.24f, height * 0.60f, width * 0.76f, height * 0.95f), fallbackMark)
        }
        canvas.restore()
    }
}


/**
 * The wheel: a hue sweep, a white centre for low saturation, and the dot under the finger.
 *
 * Everything happens in onDraw and onTouchEvent on the UI thread, so a drag cannot lag behind the
 * finger and cannot be taken away by anything else on screen.
 */
internal class ColorWheelView(
    context: Context,
    initial: Int,
    private val onPicked: (Int) -> Unit,
) : View(context) {
    private val density = resources.displayMetrics.density
    private val sweep = Paint(Paint.ANTI_ALIAS_FLAG)
    private val white = Paint(Paint.ANTI_ALIAS_FLAG)
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 3f * density
        color = Color.WHITE
    }
    private val dot = Paint(Paint.ANTI_ALIAS_FLAG)
    private val hsv = FloatArray(3)
    private var hue = 0f
    private var saturation = 1f
    private var centreX = 0f
    private var centreY = 0f
    private var radius = 1f
    /** How far the whole palette is taken towards black, 0 to 100. */
    private var darkness = 0
    private val shade = Paint(Paint.ANTI_ALIAS_FLAG)

    /** Darkens the wheel itself, so what he sees is what he will get. */
    fun setDarkness(percent: Int) {
        val next = percent.coerceIn(0, 100)
        if (next == darkness) return
        darkness = next
        invalidate()
    }

    init {
        Color.colorToHSV(initial, hsv)
        hue = hsv[0]
        saturation = hsv[1]
    }

    /** The colour under the finger at full brightness; the slider is what takes it down. */
    private fun pickedColour(): Int = Color.HSVToColor(floatArrayOf(hue, saturation, 1f))

    /** The same colour at the slider's position, which is what the wheel is showing there. */
    private fun shaded(colour: Int): Int {
        val r = (colour ushr 16) and 0xFF
        val g = (colour ushr 8) and 0xFF
        val b = colour and 0xFF
        fun shade(channel: Int): Int {
            if (darkness == 50) return channel
            return if (darkness < 50) {
                val towardsWhite = (50 - darkness) / 50f
                (channel + (255 - channel) * towardsWhite).roundToInt()
            } else {
                val towardsBlack = (darkness - 50) / 50f
                (channel * (1f - towardsBlack)).roundToInt()
            }
        }
        return (0xFF shl 24) or (shade(r) shl 16) or (shade(g) shl 8) or shade(b)
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        centreX = width / 2f
        centreY = height / 2f
        radius = minOf(width, height) / 2f - 4f * density
        val colours = IntArray(361) { index ->
            val h = if (index == 360) 0f else index.toFloat()
            Color.HSVToColor(floatArrayOf(h, 1f, 1f))
        }
        sweep.shader = android.graphics.SweepGradient(centreX, centreY, colours, null)
        white.shader = android.graphics.RadialGradient(
            centreX,
            centreY,
            radius,
            Color.WHITE,
            0x00FFFFFF,
            android.graphics.Shader.TileMode.CLAMP,
        )
    }

    override fun onDraw(canvas: Canvas) {
        canvas.drawCircle(centreX, centreY, radius, sweep)
        canvas.drawCircle(centreX, centreY, radius, white)
        if (darkness != 50) {
            // The same move the slider makes to the picked colour, drawn over the whole circle: white
            // below the middle, black above it. What he sees on the wheel is what Use will give him.
            shade.color = if (darkness < 50) {
                Color.argb((((50 - darkness) * 255) / 50), 255, 255, 255)
            } else {
                Color.argb((((darkness - 50) * 255) / 50), 0, 0, 0)
            }
            canvas.drawCircle(centreX, centreY, radius, shade)
        }
        val angle = Math.toRadians(hue.toDouble())
        val x = centreX + (Math.cos(angle) * saturation * radius).toFloat()
        val y = centreY + (Math.sin(angle) * saturation * radius).toFloat()
        dot.color = shaded(pickedColour())
        canvas.drawCircle(x, y, 9f * density, dot)
        canvas.drawCircle(x, y, 9f * density, ring)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
                pick(event.x, event.y)
                return true
            }
            MotionEvent.ACTION_UP -> {
                pick(event.x, event.y)
                onPicked(pickedColour())
                return true
            }
            MotionEvent.ACTION_CANCEL -> return true
        }
        return super.onTouchEvent(event)
    }

    private fun pick(x: Float, y: Float) {
        val dx = x - centreX
        val dy = y - centreY
        val distance = kotlin.math.sqrt(dx * dx + dy * dy)
        saturation = (distance / radius).coerceIn(0f, 1f)
        var angle = Math.toDegrees(kotlin.math.atan2(dy.toDouble(), dx.toDouble())).toFloat()
        if (angle < 0f) angle += 360f
        hue = angle
        invalidate()
    }
}
