package com.z3em99.testmessagebubbles

import android.content.Context
import android.graphics.drawable.Drawable
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewParent
import android.view.ViewTreeObserver
import android.widget.TextView
import app.valenced.Logger
import app.valenced.xposed.api.DexFinder
import de.robv.android.xposed.XC_MethodHook
import de.robv.android.xposed.XposedBridge
import org.json.JSONArray
import org.json.JSONObject
import java.lang.reflect.Field
import java.lang.reflect.Method
import java.lang.reflect.Modifier
import java.util.WeakHashMap
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicIntegerArray

/** How many passes the light sweep makes over a screen that was already laid out when the plugin started. */
private const val LIGHT_SWEEP_PASSES = 6

/** How long between those passes. */
private const val LIGHT_SWEEP_INTERVAL_MS = 250L

/** How deep the sweep walks, and how many body views one pass will look at. */
private const val LIGHT_SWEEP_MAX_DEPTH = 40
private const val LIGHT_SWEEP_MAX_VIEWS = 200

/** Native method names are namespaced by the plugin id, same as other plugins. */
internal const val PLUGIN_ID = "com.z3em99.test-message-bubbles"

private const val MESSAGE = "com.discord.chat.bridge.Message"
private const val MESSAGE_VIEW = "com.discord.chat.presentation.message.MessageView"

/** The only class that gets a bubble. Everything else in a row is a label, a name, a time or a preview. */
private const val DRAWEE_SPAN_TEXT_VIEW = "com.facebook.drawee.span.SimpleDraweeSpanTextView"

private const val DEFAULT_COLOR = 0xFF5865F2.toInt()
private const val DEFAULT_PADDING_DP = 8f

/** How many rows get a candidate dump in the log. */
private const val LOGGED_ROWS = 3

/** Above this length a text cannot be one of [TIME_PATTERNS]. */
private const val MAX_TIME_TEXT_LENGTH = 24

/** Shortest overlap that still counts as the same text when matching a view against the message body. */
private const val MIN_PREFIX = 12

/** How many reported message ids the plugin keeps. Older ids fall out first. */
private const val MAX_NOTE_IDS = 500

/** How many frames a row may stay waiting for its body before the pre-draw listener gives up. */
private const val PRE_DRAW_FRAMES = 120

/** How often the row sweep may run, however many binds arrive in between. */
private const val SWEEP_INTERVAL_MS = 400L

/** How far above a known row the sweep climbs looking for the list. */
private const val SWEEP_CLIMB = 6

/** The most views one sweep may look at, so a huge tree cannot turn a sweep into a stall. */
private const val SWEEP_MAX_SCAN = 4000

/** A wrapper this small is a row's own container, not a list. */
private const val SWEEP_WRAPPER_CHILDREN = 16

/** The most extra passes a sweep may chain while rows are still undressed on screen. */
private const val SWEEP_CHAIN_MAX = 12

/** The longer budget for a row that already has its body view and is only waiting for that view's text. */
private const val PRE_DRAW_FRAMES_WAITING_TEXT = 600

private val WHITESPACE = Regex("""\s+""")

/** The message content view's resource id name on Discord for Android. */
private const val BODY_ID = "chat_list_adapter_item_text"

/** The message body's own class on this client, as reported by his phone: MessageContentView. */
private const val BODY_CLASS_NAME = "MessageContentView"

/** The row's header container: author name, tags, timestamp. Never the body. */
private const val HEADER_ID = "header"

/** The author name inside the header: its text colour is the role colour Discord resolved for this author. */
private const val AUTHOR_NAME_ID = "author_name"

/** A right-placed bubble may take this much of the row, so a long message wraps instead of touching the far edge. */
private const val RIGHT_WIDTH_FRACTION = 0.78f

/** Room between a right-placed bubble and the row's edge. */
private const val RIGHT_MARGIN_DP = 4f

/** Field names tried, in order, when looking for the message body on the message object. */
private val BODY_NAMES = listOf(
    "content",
    "text",
    "body",
    "message",
    "plainContent",
    "formattedContent",
    "rawContent",
    "contentText",
)

// Indices into the reject tally the status line reports.
private const val REJECT_DRAWEE = 0
private const val REJECT_HIDDEN = 1
private const val REJECT_PARENT = 2
private const val REJECT_EMPTY = 3
private const val REJECT_TIME = 4
private const val REJECT_REPLY = 5
private const val REJECT_OUTSIDE = 6
private const val REJECT_HEADER = 7
private const val REJECT_COUNT = 8

/** The timestamp in the row header: "3:09 AM", "12/28/26", "Today at 9:12 PM", "28 Dec". */
private val TIME_PATTERNS = listOf(
    Regex("""^\d{1,2}:\d{2}(\s*[AaPp][Mm])?$"""),
    Regex("""^\d{1,2}/\d{1,2}(/\d{2,4})?(,?\s*\d{1,2}:\d{2}(\s*[AaPp][Mm])?)?$"""),
    Regex("""^(Today|Yesterday)\s+at\s+\d{1,2}:\d{2}(\s*[AaPp][Mm])?$""", RegexOption.IGNORE_CASE),
    Regex("""^\d{1,2}\s+[A-Za-z]{3,9}(\s+\d{1,2})?(,?\s*\d{4})?(,?\s*\d{1,2}:\d{2}(\s*[AaPp][Mm])?)?$"""),
)

/**
 * The bubble a message's text view is drawn with.
 *
 * JS writes it as JSON:
 * ```json
 * {"enabled":true,"color":"#RRGGBB","mineColor":"#RRGGBB","roleColor":false,"radius":16,
 *  "strokeColor":"#00000000","strokeWidth":0,"padding":8,
 *  "textRoleColor":false,"textCustomColor":false,"textColor":"#RRGGBB",
 *  "avatarInside":false,"meId":"123456789"}
 * ```
 * Colours are `#RRGGBB` / `#AARRGGBB` strings or packed ints. Sizes are dp. Missing keys keep the old behaviour.
 *
 * `roleColor` and `textRoleColor` are accepted but do nothing: the only role colour on this client is
 * `Message.textColor`, and on his build that is white for every message. See [ROLE_COLOUR_NOTE].
 */
internal data class BubbleStyle(
    val enabled: Boolean = false,
    val color: Int = DEFAULT_COLOR,
    /** Bubble colour for the user's own messages; null means "same as [color]". */
    val mineColor: Int? = null,
    /** Gradient stops for other people's bubbles, first to last; null when the style is solid. */
    val othersGradient: IntArray? = null,
    /** Gradient stops for the user's own bubbles; null when that style is solid. */
    val mineGradient: IntArray? = null,
    /** Gradient direction in degrees: 0 is left to right, 90 top to bottom. */
    val fillAngle: Float = 0f,
    /** Picture to fill the bubble with; empty means the colour or gradient. */
    val imageUrl: String = "",
    /** True on the start push: apply the style at each row's next bind instead of redrawing rows already on screen. */
    val initial: Boolean = false,
    /** Drawn bubble style id; empty means a plain fill. */
    val pattern: String = "",
    val patternColor: Int = 0,
    /** Fill transparency, 0..1, from the `fill` key (0 solid, 100 invisible). */
    val fillOpacity: Float = 1f,
    /** Border transparency, 0..1, from the `border` key (0 solid, 100 invisible). */
    val strokeOpacity: Float = 1f,
    val radiusDp: Float = 16f,
    val strokeColor: Int = 0,
    val strokeWidthDp: Float = 0f,
    val paddingDp: Float = DEFAULT_PADDING_DP,
    /** Vertical padding; the reference look is 8 dp horizontal with 5 dp vertical. */
    val paddingYDp: Float = DEFAULT_PADDING_DP * 0.625f,
    val textColor: Int? = null,
    /** Accepted: the role colour itself is not available on this build, so this falls back to the readable default. */
    val textRoleColor: Boolean = false,
    val textCustomColor: Boolean = false,

    /**
     * Which messages the custom text colour may paint: [TextScope.MINE] or [TextScope.EVERYONE].
     *
     * The custom colour is a shader on the message paint, so it covers the role colour the row
     * already had. "Mine" is the default, so everyone else keeps their role colour.
     */
    val textScope: String = TextScope.MINE,
    val avatarInside: Boolean = false,
    /** The signed-in user's id, as a string, sent by the JS half. */
    val meId: String? = null,
    /** Fill each author's bubble with the colour Discord painted their name in. */
    val roleColors: Boolean = false,
    /** Two-letter country code for a flag fill; empty means no flag. The `pattern` key is accepted as a code too. */
    val country: String = "",
    /** Text gradient, from and to. Both must be present or nothing is painted on the text. */
    val textGradientFrom: Int? = null,
    val textGradientTo: Int? = null,
    /** Width cap as a fraction of the row (0.75 = 75%). 0 means no cap and no re-measure. */
    val maxWidthFraction: Float = 0f,
    /** "right" | "left": where his own messages sit. The JS always sends one of the two literals. */
    val alignMine: String = "right",
    /** "right" | "left": where everyone else's messages sit. */
    val alignOthers: String = "left",
    /** "dms" | "servers" | "both". Decides whether a row gets a bubble at all. */
    val chats: String = "both",
) {
    companion object {
        fun fromJson(json: String?): BubbleStyle {
            if (json.isNullOrBlank()) return BubbleStyle()
            return try {
                val obj = JSONObject(json)
                // 0 is what made the first build look tight, so it means "default" here.
                val padding = obj.optDouble("padding", DEFAULT_PADDING_DP.toDouble()).toFloat()
                BubbleStyle(
                    enabled = obj.optBoolean("enabled", true),
                    color = colorOf(obj.opt("color"), DEFAULT_COLOR),
                    mineColor = if (obj.isNull("mineColor")) null else colorOf(obj.opt("mineColor"), DEFAULT_COLOR),
                    othersGradient = gradientOf(obj.optJSONArray("othersGradient")),
                    mineGradient = gradientOf(obj.optJSONArray("mineGradient")),
                    fillAngle = obj.optDouble("fillAngle", 0.0).toFloat(),
                    imageUrl = obj.optString("imageUrl", "").trim(),
                    initial = obj.optBoolean("initial", false),
                    pattern = obj.optString("pattern", "").trim(),
                    patternColor = colorOf(obj.opt("patternColor"), 0xFFFFFFFF.toInt()),
                    fillOpacity = transparency(obj.optDouble("fill", obj.optDouble("fillOpacity", 0.0))),
                    strokeOpacity = transparency(obj.optDouble("border", obj.optDouble("strokeOpacity", 0.0))),
                    radiusDp = obj.optDouble("radius", 16.0).toFloat(),
                    strokeColor = colorOf(obj.opt("strokeColor"), 0),
                    strokeWidthDp = obj.optDouble("strokeWidth", 0.0).toFloat(),
                    paddingDp = if (padding <= 0f) DEFAULT_PADDING_DP else padding,
                    paddingYDp = obj.optDouble("paddingY", 0.0).toFloat().takeIf { it > 0f }
                        ?: ((if (padding <= 0f) DEFAULT_PADDING_DP else padding) * 0.625f),
                    textColor = if (obj.isNull("textColor")) null else colorOf(obj.opt("textColor"), 0),
                    textRoleColor = obj.optBoolean("textRoleColor", false),
                    textCustomColor = obj.optBoolean("textCustomColor", false),
                    textScope = TextScope.parse(obj.optString("textScope", null)),
                    avatarInside = obj.optBoolean("avatarInside", false),
                    meId = obj.optString("meId", "").trim().takeIf { it.isNotEmpty() && it != "0" },
                    roleColors = obj.optBoolean("roleColors", false),
                    textGradientFrom = gradientEnd(obj, "from"),
                    textGradientTo = gradientEnd(obj, "to"),
                    // `flag` is what the settings half sends; `country` and a two-letter `pattern` are accepted too.
                    country = obj.optString("flag", "").trim().lowercase().takeIf { it.isNotEmpty() }
                        ?: obj.optString("country", "").trim().lowercase().takeIf { it.isNotEmpty() }
                        ?: obj.optString("pattern", "").trim().lowercase().takeIf { it.length == 2 }.orEmpty(),
                    maxWidthFraction = obj.optDouble("maxWidth", 0.0).toFloat().coerceIn(0f, 1f),
                    alignMine = obj.optString("alignMine", "right").trim(),
                    alignOthers = obj.optString("alignOthers", "left").trim(),
                    chats = obj.optString("chats", "both").trim(),
                )
            } catch (e: Throwable) {
                BubbleStyle()
            }
        }

        /**
         * One end of the text gradient, from the payload's `textGradient` object.
         *
         * The settings half always sends the key: either null, or an object with `from` and `to`, both lowercase
         * #rrggbb. A null object, a missing object, or either end missing means no gradient at all - one end is never
         * invented from the other.
         */
        private fun gradientEnd(obj: JSONObject, key: String): Int? {
            val gradient = obj.optJSONObject("textGradient") ?: return null
            val raw = gradient.optString(key, "").trim()
            if (raw.isEmpty()) return null
            val colour = colorOf(raw, -1)
            return colour.takeIf { it != -1 }
        }

        /** A gradient needs at least two stops; anything shorter means "solid". */
        private fun gradientOf(array: org.json.JSONArray?): IntArray? {
            if (array == null || array.length() < 2) return null
            val stops = IntArray(array.length())
            for (index in 0 until array.length()) {
                stops[index] = colorOf(array.opt(index), 0)
            }
            return stops
        }

        /** `fill` / `border` are whole percentages where 0 is solid and 100 is invisible. */
        private fun transparency(value: Double): Float {
            if (value.isNaN()) return 1f
            val percent = if (value <= 1.0) value * 100.0 else value
            return (1.0 - percent / 100.0).toFloat().coerceIn(0f, 1f)
        }

        private fun colorOf(value: Any?, fallback: Int): Int = when (value) {
            is Number -> value.toInt()
            is String -> runCatching {
                val hex = value.trim().removePrefix("#")
                when (hex.length) {
                    6 -> (0xFF000000L or hex.toLong(16)).toInt()
                    8 -> hex.toLong(16).toInt()
                    else -> fallback
                }
            }.getOrDefault(fallback)
            else -> fallback
        }
    }
}

internal const val ROLE_COLOUR_NOTE =
    "role colour: not available (Message.textColor is white on this build and no store path is verified)"

/**
 * Draws a rounded bubble behind the text of every chat message.
 *
 * Discord renders chat rows natively: `MessageView.setMessage` binds one message, so the bubble is drawn from
 * Kotlin. Rows are bound while the list scrolls, so the bind path is kept cheap: one walk of the row, an early stop
 * at the first drawee body, a per-row cache, and no posting per row.
 */
internal class BubbleHooks(private val dexFinder: DexFinder, private val log: Logger) {
    @Volatile
    private var style = BubbleStyle()

    /** Bumped on every style change, so dressed views know their bubble is stale. */
    @Volatile
    private var styleVersion = 0

    private val mainHandler = Handler(Looper.getMainLooper())

    // Main thread only. Row -> what we dressed it with.
    private val dressed = WeakHashMap<View, Dressed>()
    // Row -> the one-shot retry waiting on its next draw.
    private val retries = WeakHashMap<ViewGroup, ViewTreeObserver.OnPreDrawListener>()
    // Main thread only. Every row that has bound since the plugin started, dressed or skipped, with the message it was
    // bound to. A style push walks this so a row we skipped gets another look without waiting for a rebind.
    private val rows = WeakHashMap<ViewGroup, Bound>()

    // Main thread only. What each text view looked like before we touched it.
    private val originals = WeakHashMap<TextView, Original>()

    private val location = IntArray(2)
    private var loggedRows = 0
    private var loggedMineWait = false
    private var loggedMineRows = 0
    private var loggedUnknownPattern = false
    private var loggedBoxes = 0

    private val messageClass = dexFinder.classLoader.loadClass(MESSAGE)
    private val idField: Field = messageClass.getDeclaredField("id").apply { isAccessible = true }

    /** Every String field the message object carries, for picking the body and for reporting what it does carry. */
    private val stringFields: List<Field> = messageClass.declaredFields
        .filter { it.type == String::class.java && !Modifier.isStatic(it.modifiers) }
        .onEach { runCatching { it.isAccessible = true } }

    /** The message's own body text. Read from the message, never from the view. */
    private val bodyField: Field? = BODY_NAMES.asSequence()
        .mapNotNull { name -> stringFields.firstOrNull { it.name.equals(name, ignoreCase = true) } }
        .firstOrNull()

    /** Whether the native message carries a `bubbleStyle` field, i.e. whether a JS marker survives into native. */
    private val hasBubbleStyleField: Boolean = messageClass.declaredFields
        .any { it.name.equals("bubbleStyle", ignoreCase = true) }

    /**
     * Message ids the JS row hook reported as message rows. Every chat row goes through that hook in every channel, so
     * this is the only reliable statement about which messages deserve a bubble. Bounded: oldest ids fall out first.
     */
    private val noteIds = LinkedHashSet<String>()
    private val noteLock = Any()
    private val notesReceived = AtomicInteger()
    private val revivedNote = AtomicInteger()
    private val notedHits = AtomicInteger()
    private val dressedNoted = AtomicInteger()
    private val bodyHits = AtomicInteger()
    private val retriesScheduled = AtomicInteger()
    private val bodySeen = AtomicInteger()
    private val bodyRejects = AtomicIntegerArray(REJECT_COUNT)
    private val noCandCount = AtomicInteger()
    private val dressCalls = AtomicInteger()
    private val cachedHits = AtomicInteger()
    private val nullPicks = AtomicInteger()
    private val restores = AtomicInteger()
    private val restoreSwitch = AtomicInteger()
    private val restoreDisabled = AtomicInteger()
    private val replyOnly = AtomicInteger()
    private val staleFixed = AtomicInteger()
    private val textHits = AtomicInteger()
    private val replyBodiesSkipped = AtomicInteger()
    private val dressedIds = LinkedHashSet<String>()

    @Volatile
    private var lostSample = ""

    @Volatile
    private var replyIdSample = ""

    // Rows that ended with no bubble, dumped for the phone to name the view that draws them.
    private val bareSeen = WeakHashMap<ViewGroup, Boolean>()
    private val bareStrikes = WeakHashMap<ViewGroup, Int>()
    private val bareRows = ArrayList<String>(8)
    private val bareNonBodyClasses = LinkedHashSet<String>()
    private var bareTotal = 0
    private var bareReply = 0
    private var bareNonBody = 0
    private var bareWithBody = 0
    private var bareNoBody = 0
    private var bareReplyOnly = 0
    private var bareHidden = 0
    private var bareNotReady = 0
    private var bareReadyBare = 0

    @Volatile
    private var bareWhySample = ""

    @Volatile
    private var bareDump = ""

    @Volatile
    private var dressedDump = ""

    @Volatile
    private var bareKinds = ""

    private var alive = 0
    private var gone = 0
    private var detached = 0
    private var stale = 0
    private var bareNoted = 0
    private var refreshing = false

    @Volatile
    private var bodyState = ""

    @Volatile
    private var staleSample = ""

    @Volatile
    private var pickedClass = ""
    private val retriesFired = AtomicInteger()
    private val retriesDressed = AtomicInteger()
    private val measureDressed = AtomicInteger()
    private val measureSkipped = AtomicInteger()
    private val capApplied = AtomicInteger()
    private val textColourSkips = AtomicInteger()
    private val roleSampled = AtomicInteger()

    /** Text views whose paint shader this plugin set, so it only ever clears its own. */
    private val gradientTexts = WeakHashMap<TextView, Int>()

    /**
     * Which text views belong to the reader's own messages, so the custom text colour can be kept to
     * them. Written on every dress and on every measure pass that knows the author.
     */
    private val mineTexts = WeakHashMap<TextView, Boolean>()

    private val gradientApplied = AtomicInteger()
    private val gradientCleared = AtomicInteger()

    /** Views reached by the last style change, and tracked views still waiting for a width. */
    private val gradientReach = AtomicInteger()
    private val gradientPending = AtomicInteger()

    /** True while this plugin is itself calling measure, so the hook cannot re-enter. */
    private var measuring = false

    private val scopeSkips = AtomicInteger()
    private val placedRight = AtomicInteger()
    private val placedLeft = AtomicInteger()

    /** Text view -> its original maxWidth, so a left row can be put back exactly. */
    private val alignSaved = WeakHashMap<TextView, Int>()

    /** Text view -> its original gravity, so the client's own alignment can be put back. */
    private val gravitySaved = WeakHashMap<TextView, Int>()

    /** Text view -> its original layout width, so a row that goes back to the left is not left narrowed. */
    private val layoutWidthSaved = WeakHashMap<TextView, Int>()

    /** How many times each body view has been resized to its text, so a changing width cannot loop. */
    private val widthFixes = WeakHashMap<TextView, Int>()

    private val gravitySets = AtomicInteger()
    private val widthSets = AtomicInteger()
    private val dxSets = AtomicInteger()

    @Volatile
    private var alignProbe: String = "none"

    @Volatile
    private var lastSide = "-"

    @Volatile
    private var placeSample = ""

    @Volatile
    private var lastGravity = "-"

    /** Text views already watched for their own layout. */
    private val alignWatched = WeakHashMap<TextView, Boolean>()

    @Volatile
    private var alignWidthRoute = "not tried"

    /** Author id -> the colour Discord painted their name in. Bounded. */
    private val roleColors = object : LinkedHashMap<Long, Int>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Long, Int>?) = size > 500
    }

    @Volatile
    private var roleSample = ""

    @Volatile
    private var bodyHookState = "notInstalled"

    @Volatile
    private var draweeMethods = ""

    @Volatile
    private var rowSample = ""

    @Volatile
    private var rowLateSample = ""

    @Volatile
    private var pickSample = ""

    @Volatile
    private var nowSnapshot = "n/a"
    private val dressedOld = AtomicInteger()

    @Volatile
    private var notedSample = ""

    @Volatile
    private var boundSample = ""

    @Volatile
    private var outsideSample = ""

    @Volatile
    private var noCandSample = ""

    @Volatile
    private var attachState = "none"


    // Counters behind the status line the JS half prints. Written on the main thread, read from any thread.
    private val bindsSeen = AtomicInteger()
    private val dressedNow = AtomicInteger()
    private val revivedPush = AtomicInteger()
    private val revivedAttach = AtomicInteger()
    private val rechecks = AtomicInteger()
    private val pushes = AtomicInteger()
    private val rejects = AtomicIntegerArray(REJECT_COUNT)
    private val bindExits = AtomicIntegerArray(4)

    @Volatile
    private var bodySample = ""

    /** Rows already watched for their own attach event. */
    private val watched = WeakHashMap<ViewGroup, Boolean>()

    // --- the sweep ---------------------------------------------------------------------------------
    // A row is dressed from its own bind, and a bind only happens when the list sets a message on a row. Every row
    // already on screen when the plugin starts was bound before the hook existed, so nothing would ever dress it until
    // the list recycled it. The sweep is what covers those rows: once we know any row, its parent is the list, and
    // every undressed row in that parent is dressed from its own body view.
    private val sweeps = AtomicInteger()
    private val sweptDressed = AtomicInteger()
    private val sweptNoBody = AtomicInteger()
    private val sweptNoMessage = AtomicInteger()
    private val sweptScanned = AtomicInteger()
    private val sweptFound = AtomicInteger()
    private val sweptSkipDressed = AtomicInteger()
    private val sweptStale = AtomicInteger()
    private var sweepChain = 0

    @Volatile
    private var disposed = false

    /** Rows one pass found attached and still undressed, so the next pass knows whether to bother. */
    private var undressedLeft = 0
    private val imgHave = AtomicInteger()
    private val imgLoading = AtomicInteger()
    private val imgNone = AtomicInteger()
    private val sweepMiss = WeakHashMap<ViewGroup, Boolean>()
    private var sweepPending = false

    @Volatile
    private var lastSweepAt = 0L

    @Volatile
    private var rowMessageProbe = "not probed"

    private var rowMessageField: java.lang.reflect.Field? = null
    private var rowMessageGetter: java.lang.reflect.Method? = null

    private val authorIdField: Field? = messageClass.declaredFields
        .firstOrNull { it.name.equals("authorId", true) || it.name.equals("author_id", true) }
        ?.apply { isAccessible = true }

    private val authorField: Field? = messageClass.declaredFields
        .firstOrNull { it.name.equals("author", true) }
        ?.apply { isAccessible = true }

    private val authorIdOfAuthor: Field? = authorField?.type?.declaredFields
        ?.firstOrNull { it.name == "id" }
        ?.apply { isAccessible = true }

    /**
     * The client's own answer to "did the user write this message": Message.isCurrentUserMessageAuthor, with the
     * getter spelling as a fallback. One call, and it cannot be blind while the user store is still loading.
     */
    /** Message.getGuildId (Kotlin mangles the value-class getter, so match the prefix). Absent in a DM. */
    private val guildIdGetter: java.lang.reflect.Method? = messageClass.methods.firstOrNull {
        it.parameterTypes.isEmpty() && it.name.startsWith("getGuildId")
    }

    private val ownMethod: java.lang.reflect.Method? = messageClass.methods.firstOrNull {
        it.parameterTypes.isEmpty() && it.name == "isCurrentUserMessageAuthor"
    } ?: messageClass.methods.firstOrNull {
        it.parameterTypes.isEmpty() && it.name == "getIsCurrentUserMessageAuthor"
    }

    private val currentUserBooleanField: Field? = messageClass.declaredFields
        .firstOrNull { it.type == Boolean::class.javaPrimitiveType && it.name.contains("currentUser", true) }
        ?.apply { isAccessible = true }

    // Resolved lazily and retried until it answers: at plugin start the user store is often not ready yet,
    // which is why the JS half saw nothing for the first seconds.
    @Volatile
    private var cachedUserId: Long? = null

    /** TextView.onMeasure: the one moment a body view is guaranteed to exist and belong to its row. */
    private val onMeasureMethod: java.lang.reflect.Method? = runCatching {
        TextView::class.java.getDeclaredMethod("onMeasure", Integer.TYPE, Integer.TYPE)
            .apply { isAccessible = true }
    }.getOrNull()

    private val draweeClass: Class<*>? = runCatching {
        dexFinder.classLoader.loadClass(DRAWEE_SPAN_TEXT_VIEW)
    }.getOrNull()

    private val unhooks: List<XC_MethodHook.Unhook>

    private class Dressed(
        val messageId: String,
        val styleVersion: Int,
        val root: ViewGroup,
        val text: TextView,
        val authorId: Long?,
        val mineFallback: Boolean,
    )

    /** A row we have seen and the message it was last bound to. */
    private class Bound(val messageId: String, val message: Any, val body: String?) {
        /** The first body view this bind gave us. Later drawee views in the same row are not the body. */
        var bodyView: TextView? = null
    }

    private class Original(val background: Drawable?, val padding: IntArray, val color: Int) {
        /** Whether the view had a background of its own before this plugin touched it. */
        val hadBackground: Boolean = background != null
        /** The colour this plugin painted, or null when it painted none. */
        var painted: Int? = null

        /** Padding is written once per text view and never again. */
        var padded = false
        var appliedX = 0f
        var appliedY = 0f
    }

    /** State of one row's single walk. */
    private inner class Search(val root: ViewGroup, val relaxed: Boolean) {
        val rootWidth = root.width
        val rootHeight = root.height
        var rootLeft = 0
        var rootTop = 0
        var body: String? = null
        val candidates = ArrayList<TextView>(4)
        var replyBodies = 0
        var sawBodyClass = false
        val textViews = ArrayList<String>(8)
        var seen: ArrayList<TextView>? = null

        init {
            root.getLocationInWindow(location)
            rootLeft = location[0]
            rootTop = location[1]
        }
    }

    init {
        val setMessage = dexFinder.findMethod {
            matcher {
                declaredClass(MESSAGE_VIEW)
                usingEqStrings("message", "messageContext", "eventHandler")
            }
        } ?: error("MessageView.setMessage not found")

        log.i {
            "setMessage on ${setMessage.declaringClass.name}; body class ${draweeClass?.name ?: "NOT FOUND"}; " +
                "author id ${authorIdField?.name ?: authorField?.name ?: "not found"}; $ROLE_COLOUR_NOTE; " +
                "text colour ${if (style.textCustomColor) "custom from the style" else "left to the client"}; " +
                "bubbleStyle field ${if (hasBubbleStyleField) "present" else "absent"}"
        }

        // The body view itself. Discord sets the message content through this method on the drawee span text view, so
        // the hook fires exactly when the body exists and carries the view we need. Two community plugins for this
        // client use the same class and method.
        val bodyClass = runCatching { dexFinder.classLoader.loadClass(DRAWEE_SPAN_TEXT_VIEW) }.getOrNull()
        if (bodyClass != null) {
            draweeMethods = bodyClass.declaredMethods.map { it.name }.distinct().sorted().joinToString(",")
        }
        val setBody = bodyClass?.declaredMethods?.firstOrNull { it.name == "setDraweeSpanStringBuilder" }
        bodyHookState = when {
            bodyClass == null -> "noClass"
            setBody == null -> "noMethod"
            else -> "ok:" + setBody.declaringClass.simpleName + "." + setBody.name + "(" +
                setBody.parameterTypes.joinToString(",") { it.simpleName } + ")"
        }

        log.i { "body hook $bodyHookState; methods $draweeMethods" }

        // The message object a row currently holds, so a swept row can be dressed with its real id and author instead
        // of a blank id. A row that was bound before the plugin started never fires setMessage again, so this field is
        // the only way to know which message it shows.
        val rowClass = runCatching { dexFinder.classLoader.loadClass(MESSAGE_VIEW) }.getOrNull()
        var fieldName: String? = null
        var getterName: String? = null
        if (rowClass != null) {
            var cls: Class<*>? = rowClass
            while (cls != null && cls != Any::class.java) {
                val field = cls.declaredFields.firstOrNull { it.type == messageClass }
                if (field != null) {
                    rowMessageField = field.apply { isAccessible = true }
                    fieldName = cls.simpleName + "." + field.name
                    break
                }
                cls = cls.superclass
            }
            if (rowMessageField == null) {
                var getterClass: Class<*>? = rowClass
                while (getterClass != null && getterClass != Any::class.java) {
                    val getter = getterClass.declaredMethods.firstOrNull {
                        it.parameterCount == 0 && it.returnType == messageClass
                    }
                    if (getter != null) {
                        rowMessageGetter = getter.apply { isAccessible = true }
                        getterName = getterClass.simpleName + "." + getter.name + "()"
                        break
                    }
                    getterClass = getterClass.superclass
                }
            }
        }
        rowMessageProbe = fieldName ?: getterName ?: "none"
        log.i { "row message source $rowMessageProbe on $MESSAGE_VIEW" }

        // The body class declares onTextChanged, so this fires for MessageContentView the moment its text arrives. That
        // is the event the single pre-draw retry was standing in for.
        val onTextChanged = runCatching {
            dexFinder.classLoader.loadClass(DRAWEE_SPAN_TEXT_VIEW).getDeclaredMethod(
                "onTextChanged",
                CharSequence::class.java,
                Integer.TYPE,
                Integer.TYPE,
                Integer.TYPE,
            )
        }.getOrNull()

        unhooks = listOfNotNull(
            setMessage.hook(before = ::recordRow, after = ::bind),
            onMeasureMethod?.hook(before = ::beforeMeasure, after = ::afterMeasure),
            setBody?.hook(after = { param -> onBodyText(param.thisObject as? TextView) }),
            onTextChanged?.hook(after = { param -> onBodyTextChanged(param.thisObject as? TextView) }),
        )
    }

    /**
     * Records the row and its message before Discord fills the row in.
     *
     * `setMessage` creates the row's content, so the body hook fires inside it; the row has to be known by then or the
     * body would arrive for a row the plugin cannot name.
     */
    private fun recordRow(param: XC_MethodHook.MethodHookParam) {
        val root = param.thisObject as? ViewGroup ?: run {
            bindExits.incrementAndGet(0)
            return
        }
        val message = param.args.getOrNull(0) ?: run {
            bindExits.incrementAndGet(1)
            return
        }
        val id = runCatching { idField.get(message) as? String }.getOrNull() ?: run {
            bindExits.incrementAndGet(2)
            return
        }

        val noted = isNoted(id)
        if (noted) {
            notedHits.incrementAndGet()
            if (notedSample.isEmpty()) notedSample = id.take(24)
        } else if (boundSample.isEmpty()) {
            boundSample = id.take(24)
        }

        val body = if (noted) {
            null
        } else {
            bodyField?.let { field -> runCatching { field.get(message) as? String }.getOrNull() }
                ?.takeIf { it.isNotEmpty() }
        }
        if (body == null && !noted) bindExits.incrementAndGet(3)
        else if (body != null && bodySample.isEmpty()) bodySample = body.take(24)

        rows[root] = Bound(id, message, body)
        bindsSeen.incrementAndGet()
        watchRow(root)
    }

    /** The body view got its content. Dress the row that owns it, whatever else the row looks like. */
    private fun onBodyText(view: TextView?) {
        if (view == null) return
        if (view.javaClass.simpleName != BODY_CLASS_NAME) return
        val root = rowOf(view) ?: return
        val bound = rows[root] ?: return
        bound.bodyView = view
        val cached = dressed[root]
        if (cached != null && cached.text === view && cached.messageId == bound.messageId &&
            cached.styleVersion == styleVersion
        ) {
            return
        }
        if (insideReply(view, root)) return

        dress(root, bound.messageId, view, bound.message)
        bodyHits.incrementAndGet()
    }

    /**
     * The body view's text just changed. Dress its row right here if that row is not already dressed for the message it
     * currently holds, and do nothing else. An empty text is ignored: a cleared view is a view on its way out.
     */
    private fun onBodyTextChanged(view: TextView?) {
        if (view == null) return
        if (view.javaClass.simpleName != BODY_CLASS_NAME) return
        if (view.text.isNullOrEmpty()) return
        val root = rowOf(view) ?: return
        val bound = rows[root] ?: return
        if (insideReply(view, root)) {
            replyBodiesSkipped.incrementAndGet()
            return
        }
        val cached = dressed[root]
        if (cached != null && cached.messageId == bound.messageId && cached.text === view) return
        dress(root, bound.messageId, view, bound.message)
        textHits.incrementAndGet()
    }

    /** The nearest ancestor that is a row this plugin has seen at setMessage. */
    private fun rowOf(view: View): ViewGroup? {
        var parent: ViewParent? = view.parent
        while (parent is View) {
            if (parent is ViewGroup && rows.containsKey(parent)) return parent
            parent = parent.parent
        }
        return null
    }

    /** Runs on the main thread, after Discord bound [message] to the row view. */
    private fun bind(param: XC_MethodHook.MethodHookParam) {
        val root = param.thisObject as? ViewGroup ?: return
        val message = param.args.getOrNull(0) ?: return
        val id = runCatching { idField.get(message) as? String }.getOrNull() ?: return
        val bound = rows[root] ?: return
        val noted = isNoted(id)
        val body = bound.body

        // Same message, same style: already done.
        val cached = dressed[root]
        var previousView: TextView? = null
        if (cached != null && cached.messageId != id) {
            // The row now shows a different message, so the record describes a view that no longer belongs to it: drop
            // the record. Its drawable is put back only once the new body is in hand, so a row is never left bare while
            // the new body is still arriving.
            previousView = cached.text
            dressed.remove(root)
        } else if (cached != null) {
            if (cached.styleVersion == styleVersion && cached.text.parent != null) {
                cachedHits.incrementAndGet()
                return
            }
            // Same message on the same row: the body view it already has stays its body, unless the row has replaced
            // it - an accessories view that rebuilds its child leaves the record pointing at a view that is gone.
            val current = currentBodyOf(root)
            if (current != null && current !== cached.text) {
                staleFixed.incrementAndGet()
                dress(root, id, current, message)
                return
            }
            if (cached.text.parent != null) {
                dress(root, id, cached.text, message)
                return
            }
        }

        discoverRowMessageField(root, message)
        // No sweep in this build: the measure pass reaches every row that is laid out.
        if (rowSample.isEmpty()) rowSample = describeRow(root)
        if (rowLateSample.isEmpty() && root.isAttachedToWindow) rowLateSample = describeRow(root)
        val chosen = select(root, if (noted) null else body, relaxed = noted)
        if (chosen != null) {
            pickedClass = chosen.javaClass.simpleName
            if (pickSample.isEmpty()) pickSample = describeView(chosen)
        }
        if (chosen == null) {
            nullPicks.incrementAndGet()
            // Nothing safe to draw on yet, and no retry and no timer in this build: the body view has to measure
            // before it can be drawn, and the measure hook dresses the row at that moment.
            return
        }

        if (previousView != null && previousView !== chosen) {
            restoreSwitch.incrementAndGet()
            restore(previousView)
        }
        dress(root, id, chosen, message)
    }

    /**
     * One walk of the row, choosing the body.
     *
     * The message object already says whether this row has text and what it says, so the view's own text is only a
     * tie-breaker, never a requirement: a row whose body view has not been filled in yet still gets its bubble.
     */
    private fun select(root: ViewGroup, body: String?, relaxed: Boolean = false): TextView? {
        val search = Search(root, relaxed)
        search.body = body
        if (loggedRows < LOGGED_ROWS) search.seen = ArrayList(4)

        walk(root, search)

        if (search.seen != null) {
            loggedRows++
            logRow(search)
        }
        if (search.candidates.isEmpty() && search.replyBodies > 0) replyOnly.incrementAndGet()
        if (relaxed && search.candidates.isEmpty() && search.textViews.isNotEmpty()) {
            noCandCount.incrementAndGet()
            if (noCandSample.isEmpty()) noCandSample = search.textViews.joinToString(",")
        }
        return pick(search, relaxed)
    }

    /** Depth-first walk, collecting every drawee view in the row that could be the body. */
    private fun walk(view: View, search: Search) {
        if (view is TextView) {
            evaluate(view, search)
            return
        }
        if (view is ViewGroup) {
            // The header holds the author name, the tags and the timestamp. Nothing in it is the message body, and the
            // role emoji lives in there too, which is the view selection used to pick.
            if (idNameOf(view) == HEADER_ID) return count(REJECT_HEADER)
            for (index in 0 until view.childCount) walk(view.getChildAt(index), search)
        }
    }

    private fun evaluate(view: TextView, search: Search) {
        val isBody = view.javaClass.simpleName == BODY_CLASS_NAME
        if (isBody) {
            bodySeen.incrementAndGet()
            search.sawBodyClass = true
        }
        if (search.textViews.size < 8) search.textViews.add(view.javaClass.simpleName)
        if (view.visibility != View.VISIBLE) return reject(REJECT_HIDDEN, isBody)
        if (view.parent == null) return reject(REJECT_PARENT, isBody)
        if (insideReply(view, search.root)) {
            if (isBody) search.replyBodies++
            return reject(REJECT_REPLY, isBody)
        }
        // A row the JS row hook reported is a message row by construction, so the window test is skipped for it.
        if (!search.relaxed && !insideRow(view, search)) return reject(REJECT_OUTSIDE, isBody)

        val text = view.text?.toString().orEmpty()
        // A view with no text can never be a message body. This is what put the bubble on the role emoji.
        if (text.isEmpty()) return reject(REJECT_EMPTY, isBody)
        if (text.length <= MAX_TIME_TEXT_LENGTH && isTimestamp(text)) return reject(REJECT_TIME, isBody)

        search.seen?.add(view)
        search.candidates.add(view)
    }

    private fun reject(reason: Int, isBody: Boolean) {
        rejects.incrementAndGet(reason)
        if (isBody) bodyRejects.incrementAndGet(reason)
    }

    /**
     * Chooses the body by what identifies it, not by being the first view of a class.
     *
     * Order: a resource id that names itself as message text, then any id that reads as message content, then the
     * largest text box in the row once the header is excluded. Every candidate has text by now; a view with no text is
     * never the body.
     */
    private fun pick(search: Search, relaxed: Boolean): TextView? {
        // The body is MessageContentView and nothing else. No fallback can reach a label, an alt text, an author name or
        // a timestamp, and a row without a MessageContentView stays bare: text only.
        return search.candidates
            .filter { it.javaClass.simpleName == BODY_CLASS_NAME }
            .maxByOrNull { it.width.toLong() * it.height }
    }

    private fun normalise(text: String): String = text.replace(WHITESPACE, " ").trim()

    /** The resource id name of a view, e.g. chat_list_adapter_item_text, or null when it has none. */
    private fun idNameOf(view: View): String? = runCatching {
        if (view.id != View.NO_ID) view.resources.getResourceEntryName(view.id) else null
    }.getOrNull()

    private fun count(reason: Int) {
        rejects.incrementAndGet(reason)
    }

    private fun insideRow(view: View, search: Search): Boolean {
        if (search.rootWidth <= 0 || search.rootHeight <= 0) return true
        // A view that has not been measured yet sits at 0,0 with no size; that is not evidence of being another row.
        if (view.width <= 0 || view.height <= 0) return true
        view.getLocationInWindow(location)
        val viewLeft = location[0]
        val viewTop = location[1]
        val outside = viewLeft >= search.rootLeft + search.rootWidth ||
            viewTop >= search.rootTop + search.rootHeight ||
            viewLeft + view.width <= search.rootLeft ||
            viewTop + view.height <= search.rootTop
        if (outside && outsideSample.isEmpty()) {
            outsideSample = "row(${search.rootLeft},${search.rootTop},${search.rootWidth}x${search.rootHeight}) " +
                "view($viewLeft,$viewTop,${view.width}x${view.height}) ${view.javaClass.simpleName}"
        }
        return !outside
    }

    /**
     * True when [view] belongs to the quoted message inside this row.
     *
     * The quoted container is found by its resource id (`reply_preview_view` in the row dump), not by any ancestor whose
     * class happens to contain "Reply": that test rejected a message's own body whenever the whole row sat under a
     * reply-named container.
     */
    private fun insideReply(view: View, root: ViewGroup): Boolean {
        // The view's own id: the reply preview's text carries `reply_text`, and its container is not always an ancestor
        // this walk reaches before the row.
        idNameOf(view)?.let { own ->
            if (own.contains("reply", ignoreCase = true)) {
                if (replyIdSample.isEmpty()) replyIdSample = own
                return true
            }
        }
        if (view.javaClass.simpleName.contains("Reply", ignoreCase = true)) return true

        // Every ancestor up to the row, by id and by class name.
        var parent: ViewParent? = view.parent
        while (parent is View) {
            val idName = idNameOf(parent)
            if (idName != null && idName.contains("reply", ignoreCase = true)) {
                if (replyIdSample.isEmpty()) replyIdSample = idName
                return true
            }
            if (parent.javaClass.simpleName.contains("Reply", ignoreCase = true)) return true
            if (parent === root) return false
            parent = parent.parent
        }
        return false
    }

    private fun isTimestamp(text: CharSequence): Boolean {
        for (pattern in TIME_PATTERNS) if (pattern.matches(text)) return true
        return false
    }

    /**
     * One retry for a row that was skipped because its text was not ready.
     *
     * A single [ViewTreeObserver.OnPreDrawListener] on the row: it re-checks the text once, dresses the row if the
     * text is final now, and removes itself either way. It is also removed if the row detaches first, so a recycled
     * view never carries a listener for a message it no longer shows. It never sets padding and never requests layout.
     */
    private fun scheduleRetry(root: ViewGroup, id: String, message: Any) {
        if (retries.containsKey(root)) return

        val observer = root.viewTreeObserver
        if (!observer.isAlive) {
            // Bound before the row reached a window: no observer to hook yet. Try once when it attaches.
            root.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
                override fun onViewAttachedToWindow(view: View) {
                    view.removeOnAttachStateChangeListener(this)
                    scheduleRetry(root, id, message)
                }

                override fun onViewDetachedFromWindow(view: View) = Unit
            })
            return
        }

        // Stays on the row until the row is dressed, so the frame in which the body first appears is dressed before it
        // paints. Removed on dress, on detach, on dispose, and after a frame budget so a row that will never have a body
        // - a media message - does not cost a walk every frame for the rest of its life.
        val listener = object : ViewTreeObserver.OnPreDrawListener {
            private var frames = 0

            override fun onPreDraw(): Boolean {
                frames++
                retriesFired.incrementAndGet()
                // A row with no body view at all is a media row and will never dress, so it gets the short budget. A row
                // that already has its body view and is only waiting for the text to land is still filling in, so it
                // keeps its retry for ten seconds instead of two. Either way the row stops costing a walk per frame.
                val waitingText = currentBodyOf(root)?.let {
                    it.visibility == View.VISIBLE && it.text.isNullOrEmpty()
                } == true
                if (frames > if (waitingText) PRE_DRAW_FRAMES_WAITING_TEXT else PRE_DRAW_FRAMES) {
                    removeRetry(root, this)
                    return true
                }
                val bound = rows[root]
                if (bound == null || !root.isAttachedToWindow) {
                    removeRetry(root, this)
                    return true
                }
                val entry = dressed[root]
                if (entry != null && entry.messageId == bound.messageId && entry.text.parent != null) {
                    removeRetry(root, this)
                    return true
                }
                // Cheap skip: a row with no children cannot have a body yet, so do not walk it.
                if (root.childCount == 0) return true

                val chosen = select(root, bound.body, relaxed = isNoted(bound.messageId))
                if (chosen != null) {
                    dress(root, bound.messageId, chosen, bound.message)
                    retriesDressed.incrementAndGet()
                    removeRetry(root, this)
                }
                return true
            }
        }

        retries[root] = listener
        retriesScheduled.incrementAndGet()
        observer.addOnPreDrawListener(listener)

        root.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(view: View) = Unit

            override fun onViewDetachedFromWindow(view: View) {
                removeRetry(root, listener)
                view.removeOnAttachStateChangeListener(this)
            }
        })
    }

    private fun removeRetry(root: ViewGroup, listener: ViewTreeObserver.OnPreDrawListener) {
        if (retries[root] !== listener) return
        retries.remove(root)
        val observer = root.viewTreeObserver
        if (observer.isAlive) observer.removeOnPreDrawListener(listener)
    }

    private fun logRow(search: Search) {
        val seen = search.seen ?: return
        val hit = search.candidates.firstOrNull()

        val lines = StringBuilder()
        lines.append("bind body='").append(snippet(search.body)).append("' hit=")
            .append(hit?.let { "${it.javaClass.simpleName} ${snippet(it.text)}" } ?: "none")
        if (seen.size > 1) {
            lines.append("\n  drawee views: ")
            lines.append(seen.joinToString(" | ") { "${it.width}x${it.height} ${snippet(it.text)}" })
        }
        log.i { lines.toString() }
    }

    private fun snippet(text: CharSequence?): String =
        if (text == null) "null" else if (text.length <= 40) "'$text'" else "'${text.subSequence(0, 40)}…'"

    private fun dress(root: ViewGroup, id: String, text: TextView, message: Any?) {
        // Scope first: a row outside the chosen chats keeps the client's own look and is not recorded as dressed.
        if (!inScope(message)) {
            scopeSkips.incrementAndGet()
            restore(text)
            return
        }
        dressCalls.incrementAndGet()
        synchronized(dressedIds) {
            if (dressedIds.size < 500) dressedIds.add(id)
        }
        val previous = dressed[root]
        if (previous == null) {
            dressedNow.incrementAndGet()
            if (isNoted(id)) dressedNoted.incrementAndGet() else dressedOld.incrementAndGet()
        }
        if (previous != null && previous.messageId != id && previous.text !== text) {
            restoreSwitch.incrementAndGet()
            restore(previous.text)
        }

        val authorId = authorIdOf(message)
        val entry = Dressed(id, styleVersion, root, text, authorId, mineFallback(message, authorId))
        dressed[root] = entry

        if (loggedMineRows < 3) {
            loggedMineRows++
            log.i {
                "mine row author=${entry.authorId} meId=${style.meId} native=${cachedUserId} " +
                    "mine=${isMine(entry)} color=${if (isMine(entry)) "mineColor" else "color"}"
            }
        }

        render(entry)
        if (dressedDump.isEmpty()) {
            val index = (root.parent as? ViewGroup)?.indexOfChild(root) ?: -1
            dressedDump = "i=$index " + describeZone(root)
        }
        refreshNow()

        if (loggedBoxes < LOGGED_ROWS) {
            loggedBoxes++
            logBox(entry)
        }
    }

    /** One line per bubbled row with every number needed to see why a pill is too small. */
    private fun logBox(entry: Dressed) {
        val text = entry.text
        val layout = text.layout ?: return
        var widest = 0f
        var left = Float.MAX_VALUE
        for (line in 0 until layout.lineCount) {
            widest = maxOf(widest, layout.getLineRight(line) - layout.getLineLeft(line))
            left = minOf(left, layout.getLineLeft(line))
        }
        log.i {
            "box w=${text.width} h=${text.height} lines=${layout.lineCount} widest=${widest.toInt()} " +
                "lineLeft=${if (left == Float.MAX_VALUE) 0 else left.toInt()} " +
                "pad=${text.totalPaddingLeft}/${text.totalPaddingRight} " +
                "layoutW=${layout.width} scrollX=${text.scrollX} " +
                "dir=${layout.getParagraphDirection(0)}"
        }
    }

    // --- who wrote it -----------------------------------------------------------------------------

    private fun nativeUserId(): Long? {
        cachedUserId?.let { return it }
        val resolved = resolveCurrentUserId(dexFinder.classLoader) ?: return null
        cachedUserId = resolved
        return resolved
    }

    private fun authorIdOf(message: Any?): Long? {
        if (message == null) return null
        authorIdField?.let { field ->
            idOf(runCatching { field.get(message) }.getOrNull())?.let { return it }
        }
        val author = authorField?.let { runCatching { it.get(message) }.getOrNull() } ?: return null
        authorIdOfAuthor?.let { field ->
            idOf(runCatching { field.get(author) }.getOrNull())?.let { return it }
        }
        // Kotlin types often expose the id through a getter rather than a field.
        return runCatching { idOf(author.javaClass.getMethod("getId").invoke(author)) }.getOrNull()
    }

    private fun idOf(value: Any?): Long? = when (value) {
        is Number -> value.toLong()
        is String -> value.toLongOrNull()
        else -> null
    }

    /** Used only when the JS half did not send meId: the old native paths, which are not reliable here. */
    private fun mineFallback(message: Any?, authorId: Long?): Boolean {
        if (message == null) return false
        ownMethod?.let { method ->
            runCatching { method.invoke(message) as? Boolean }.getOrNull()?.let { return it }
        }
        currentUserBooleanField?.let { field ->
            runCatching { field.getBoolean(message) }.getOrNull()?.let { return it }
        }
        val me = nativeUserId() ?: return false
        return authorId != null && authorId != 0L && authorId == me
    }

    /**
     * Whether this row is the user's own message, independent of any colour.
     *
     * [isMine] answers "which colour", and it deliberately returns false when one colour is used for everything. That
     * is right for painting and wrong for anything that keys on authorship - alignment in particular, which put every
     * row on the same side because every row looked like somebody else's.
     */
    private fun isOwn(entry: Dressed): Boolean {
        if (entry.mineFallback) return true
        val authorId = entry.authorId ?: return false
        if (authorId == 0L) return false
        val meId = style.meId?.takeIf { it.isNotEmpty() } ?: nativeUserId()?.toString() ?: return false
        return authorId.toString() == meId
    }

    private fun isMine(entry: Dressed): Boolean {
        // One colour for all bubbles: no comparison, no reflection, no repaint.
        val style = this.style
        if (style.mineColor == null || style.mineColor == style.color) return false

        // Both sides are compared as strings: the message field may be a number while the payload sends a string.
        val meId = style.meId?.takeIf { it.isNotEmpty() } ?: nativeUserId()?.toString()
        if (meId == null) return entry.mineFallback

        val authorId = entry.authorId ?: return entry.mineFallback
        if (authorId == 0L) return entry.mineFallback
        return authorId.toString() == meId
    }

    /** Read by the JS half at start and printed to the plugin log. */
    fun mineMode(): String {
        val native = nativeUserId()
        return when {
            native != null && authorIdField != null -> "native current user $native vs author id"
            native != null && authorField != null -> "native current user $native vs author.id"
            style.meId != null && (authorIdField != null || authorField != null) -> "meId from JS vs author id"
            style.meId != null -> "meId from JS, but no author id field on ${messageClass.name}"
            currentUserBooleanField != null -> "boolean field ${currentUserBooleanField.name}"
            else -> "no mine detection (neither native user nor meId available)"
        }
    }

    // --- drawing ----------------------------------------------------------------------------------

    private fun render(entry: Dressed) {
        val current = style
        val text = entry.text
        val root = entry.root

        val mine = isMine(entry)
        // Authorship, not the colour choice: the text scope asks "is this his message", while [isMine]
        // answers "which bubble colour" and says no whenever both bubbles share one colour - which is
        // every install that never set a second colour, and it made "My messages only" paint nothing.
        mineTexts[text] = isOwn(entry)
        sampleRoleColor(root, entry.authorId)
        val roleColor = if (current.roleColors) entry.authorId?.let { roleColors[it] } else null
        val bubbleColor = roleColor ?: if (mine) current.mineColor ?: current.color else current.color
        val gradientStops = if (mine) current.mineGradient else current.othersGradient
        val gradientAngle = current.fillAngle
        val hasGradient = gradientStops != null && gradientStops.size >= 2

        val fillColor = withOpacity(if (hasGradient) gradientStops!![0] else bubbleColor, current.fillOpacity)
        val gradientColors = if (hasGradient) {
            IntArray(gradientStops!!.size) { withOpacity(gradientStops[it], current.fillOpacity) }
        } else {
            null
        }
        val strokeColor = withOpacity(current.strokeColor, current.strokeOpacity)
        val fillAlpha = fillAlphaOf(current.fillOpacity)

        val original = originals[text] ?: run {
            // Never capture our own drawable as the original: if this view was dressed before the record was lost, the
            // original is nothing, not a bubble.
            val current = text.background
            Original(
                if (current is BubbleDrawable) null else current,
                intArrayOf(text.paddingLeft, text.paddingTop, text.paddingRight, text.paddingBottom),
                text.currentTextColor,
            ).also { originals[text] = it }
        }

        // TEXT COLOUR IS NEVER WRITTEN IN THIS BUILD.
        //
        // Custom Text Color and Role Text Color both write the message text colour, and this test build exists to be
        // run next to them. So there is no setTextColor call anywhere in this file: the style's textColor and
        // textCustomColor are parsed (so the payload is identical to the real plugin's) and then deliberately ignored.
        // The token `textColour=never-written` in the status line is what proves it at runtime.
        textColourSkips.incrementAndGet()

        if (!current.enabled) {
            restoreDisabled.incrementAndGet()
            restore(text)
            return
        }

        // Only wait for the id when his own colour is actually different from everyone else's; with one colour for
        // all bubbles there is nothing to wait for.
        if (current.mineColor != null && current.mineColor != current.color &&
            current.meId == null && nativeUserId() == null
        ) {
            // The id is not known yet, so this row cannot be told apart as mine or theirs. Draw it anyway with the
            // shared colour: restoring here took the bubble off every row on screen on every style push, which is the
            // bubble he watched disappear. When meId arrives the next push repaints with the right colour.
            if (!loggedMineWait) {
                loggedMineWait = true
                log.i { "meId not known yet: drawing the shared colour until it arrives" }
            }
        }

        // Padding is written exactly once per text view, the first time this plugin attaches to it, and never again:
        // not on a bind, not on a style push, not when the row is rebound after scrolling. That single write happens
        // with the view's first layout, which is what keeps it from blanking a row that is already on screen.
        val density = text.resources.displayMetrics.density
        val styleX = dp(text.context, current.paddingDp)
        val styleY = dp(text.context, current.paddingYDp)
        // At a large radius the stadium curve eats into the first and last characters unless the padding clears it, so
        // the padding written on the view is at least that much. It has to be in the padding rather than in the drawn
        // box, because the pill is now exactly the view's box.
        val corner = BubbleGeometry.cornerInset(
            radiusPx = current.radiusDp * density,
            textTop = styleY,
            textHeight = text.lineHeight.toFloat(),
            slack = density,
        )
        val padX = maxOf(styleX, corner)
        if (!original.padded) {
            original.padded = true
            original.appliedX = padX
            original.appliedY = styleY
            text.setPadding(
                original.padding[0] + padX.toInt(),
                original.padding[1] + styleY.toInt(),
                original.padding[2] + padX.toInt(),
                original.padding[3] + styleY.toInt(),
            )
        }

        val insetY = original.appliedY
        val insetX = maxOf(original.appliedX, corner)

        val existing = text.background
        val imageUrl = current.imageUrl
        val image = if (imageUrl.isNotEmpty()) BubbleImages.cached(imageUrl) else null
        val imageLoading = imageUrl.isNotEmpty() && image == null
        when {
            imageUrl.isEmpty() -> imgNone.incrementAndGet()
            image != null -> imgHave.incrementAndGet()
            else -> imgLoading.incrementAndGet()
        }
        if (imageUrl.isNotEmpty() && image == null) {
            BubbleImages.load(imageUrl) { repaint() }
        }

        val patternId = current.pattern
        val gradientKey = (if (gradientColors != null) gradientColors.contentHashCode() * 31 + gradientAngle.toInt() else 0) * 31 +
            patternId.hashCode() * 31 + current.patternColor * 31 + imageUrl.hashCode()
        val bubbleDone = existing is BubbleDrawable &&
            existing.styleVersion == styleVersion &&
            existing.color == fillColor &&
            existing.fillAlpha == fillAlpha &&
            existing.imageLoading == imageLoading &&
            existing.flagCode == current.country.orEmpty() &&

            existing.gradientKey == gradientKey
        if (!bubbleDone) {
            text.background = BubbleDrawable(
                host = text,
                color = fillColor,
                gradientColors = gradientColors,
                gradientAngle = gradientAngle,
                patternId = patternId,
                patternColor = withOpacity(current.patternColor, current.fillOpacity),
                image = image,
                gradientKey = gradientKey,
                radiusDp = current.radiusDp,
                strokeColor = strokeColor,
                strokeWidthDp = current.strokeWidthDp,
                insetX = insetX,
                insetY = insetY,
                styleVersion = styleVersion,
                fillAlpha = fillAlpha,
                imageLoading = imageLoading,
                flagCode = current.country.orEmpty(),
                rowWidthOf = { root.width },
                rowOf = { rowOf(text) },
                edgeMarginPx = dp(text.context, RIGHT_MARGIN_DP),
            )
        }
        text.invalidate()
        watchTextLayout(text, root)
        applyPlacement(root, text, isOwn(entry))
        applyTextGradient(text)
    }

    private fun restore(text: TextView) {
        restores.incrementAndGet()
        clearTextGradient(text)
        val original = originals[text] ?: return
        text.background = original.background
        // TEXT COLOUR IS NEVER WRITTEN, here or anywhere else in this build: this plugin only ever puts back the
        // background it replaced. Custom Text Color and Role Text Color own the text colour and are left alone.
        text.invalidate()
    }

    // --- JS entry points --------------------------------------------------------------------------

    /** JS half: new style. Repaints every message currently on screen. */
    fun setStyle(json: String?) {
        style = BubbleStyle.fromJson(json)
        val pattern = style.pattern
        if (pattern.isNotEmpty() && !BubblePattern.isKnown(pattern) && !loggedUnknownPattern) {
            loggedUnknownPattern = true
            log.i { "unknown pattern '$pattern': drawing a plain pill" }
        }
        styleVersion++
        repaint()
    }

    fun clear() {
        style = BubbleStyle(enabled = false)
        styleVersion++
        repaint()
    }

    /**
     * Re-renders every row already on screen with the current style, and gives every row we skipped one more look.
     *
     * The first part is the old behaviour: rows in the cache get the new style. The second part is what reaches a bare
     * row: a row that was skipped has no cache entry, so a cache walk never touched it. This walks every row that has
     * bound since the plugin started, and for one that is still attached and still has no bubble it re-runs selection
     * and dresses it if a body is there now. Nothing here lays out or pads a measured row.
     */
    private fun repaint() {
        pushes.incrementAndGet()
        mainHandler.post { runCatching { refreshGradients() } }
        mainHandler.post {
            val version = styleVersion
            var repainted = 0
            var revived = 0
            var bare = 0
            val entries = rows.entries.toList()
            // Unconditional, before any work: this line is the only proof a push reached the jar at all.
            log.i {
                "push enter rows=${entries.size} seen=${rows.size} dressed=${dressed.size} " +
                    "attached=${entries.count { it.key.isAttachedToWindow }}"
            }
            for ((root, bound) in entries) {
                val cached = dressed[root]
                if (cached != null && !inScope(bound.message)) {
                    dressed.remove(root)
                    restore(cached.text)
                    continue
                }
                if (cached != null) {
                    if (cached.styleVersion == version) continue
                    val updated = Dressed(
                        cached.messageId,
                        version,
                        cached.root,
                        cached.text,
                        cached.authorId,
                        cached.mineFallback,
                    )
                    dressed[cached.root] = updated
                    render(updated)
                    repainted++
                    continue
                }

                // Bare row: skipped earlier. Only worth another look while it is still on screen.
                if (!root.isAttachedToWindow) continue
                val chosen = select(root, bound.body, relaxed = isNoted(bound.messageId)) ?: run {
                    bare++
                    continue
                }
                dress(root, bound.messageId, chosen, bound.message)
                revivedPush.incrementAndGet()
                revived++
            }
            log.i { "push repainted=$repainted revived=$revived bare=$bare seen=${rows.size}" }
            if (rowLateSample.isEmpty()) {
                rows.keys.firstOrNull { it.isAttachedToWindow }?.let { rowLateSample = describeRow(it) }
            }
            refreshNow()
        }
    }

    /**
     * One line of plain text for the JS half to print into the log he can copy.
     *
     * It only reads counters, so it is safe from the JS thread: `bare` is approximate because rows are held weakly and
     * the maps are main-thread only.
     */
    /**
     * One compact description of a row: how many children it has and, for each of the first eight views, its class, its
     * resource id name and, for text views, the text length and whether it is the drawee class. This is what tells us
     * which view is the body on this client without an APK.
     */
    private fun describeRow(root: ViewGroup): String {
        val parts = ArrayList<String>(24)
        fun walk(view: View) {
            if (parts.size >= 24) return
            val idName = runCatching {
                if (view.id != View.NO_ID) view.resources.getResourceEntryName(view.id) else null
            }.getOrNull()
            val text = (view as? TextView)?.text?.toString().orEmpty()
            parts.add(
                view.javaClass.simpleName +
                    (idName?.let { "#$it" } ?: "") +
                    if (view is TextView) {
                        "(len=${text.length}" + (if (draweeClass?.isInstance(view) == true) ",d" else "") + ")"
                    } else {
                        ""
                    },
            )
            if (view is ViewGroup) for (index in 0 until minOf(view.childCount, 12)) walk(view.getChildAt(index))
        }
        runCatching { walk(root) }
        return "n=${root.childCount} " + parts.joinToString(" ")
    }

    /**
     * Dumps only what can be the body: the row walked with the header and the reply preview skipped, so the cap is
     * filled with candidates instead of with the author name and the role emoji. Each entry is `top:index Class#id(len,d)`.
     * When nothing is left the dump says so, because that would mean the body really is inside a skipped subtree.
     */
    private fun describeZone(root: ViewGroup): String {
        val parts = ArrayList<String>(24)
        var skipped = 0
        fun walk(view: View, top: Int, index: Int) {
            if (parts.size >= 24) return
            val idName = idNameOf(view)
            val className = view.javaClass.simpleName
            val isHeader = idName == HEADER_ID
            if (isHeader || insideReply(view, root)) {
                skipped++
                return
            }
            val text = (view as? TextView)?.text?.toString().orEmpty()
            parts.add(
                "$top:$index $className" + (idName?.let { "#$it" } ?: "") +
                    if (view is TextView) {
                        "(len=${text.length}" + (if (draweeClass?.isInstance(view) == true) ",d" else "") + ")"
                    } else {
                        ""
                    },
            )
            if (view is ViewGroup) {
                for (child in 0 until view.childCount) walk(view.getChildAt(child), top, child)
            }
        }
        runCatching {
            for (top in 0 until root.childCount) walk(root.getChildAt(top), top, top)
        }
        return if (parts.isEmpty()) {
            "EMPTY zone=0 skipped=$skipped"
        } else {
            "skipped=$skipped " + parts.joinToString(" ")
        }
    }

    /**
     * Dumps a row that is on screen with no bubble, up to eight of them, and counts what those rows contain: a reply
     * container, or a text view that is not the plain body class. Main thread only.
     */
    private fun captureBare(root: ViewGroup) {
        if (bareSeen.containsKey(root)) return
        bareSeen[root] = true
        bareTotal++

        var reply = false
        var hasBody = false
        var ownBody: TextView? = null
        var ownHidden = false
        val others = LinkedHashSet<String>()
        fun scan(view: View) {
            val idName = idNameOf(view)
            val className = view.javaClass.simpleName
            if (view is TextView && className == BODY_CLASS_NAME && ownBody == null && !insideReply(view, root)) {
                ownBody = view
                ownHidden = view.visibility != View.VISIBLE
            }
            // An uninflated ViewStub with a reply id is not a reply: it has no content and inflates only for a real one.
            if (className.contains("Reply", ignoreCase = true) ||
                (idName?.contains("reply", ignoreCase = true) == true && className != "ViewStub")
            ) {
                reply = true
            }
            if (className == BODY_CLASS_NAME) hasBody = true
            if (view is TextView && view.text?.isNotEmpty() == true && className != BODY_CLASS_NAME) {
                others.add(className)
            }
            if (view is ViewGroup) for (index in 0 until view.childCount) scan(view.getChildAt(index))
        }
        runCatching { scan(root) }

        // Why this row is bare: no body view at all, only a quoted one, a hidden one, one with no text yet, or one
        // that is ready and still not dressed.
        val body = ownBody
        when {
            !hasBody -> bareNoBody++
            body == null -> bareReplyOnly++
            ownHidden -> bareHidden++
            body.text.isNullOrEmpty() -> bareNotReady++
            else -> bareReadyBare++
        }
        if (bareWhySample.isEmpty()) {
            bareWhySample = if (body == null) {
                "own=none"
            } else {
                describeView(body) + " hidden=" + ownHidden
            }
        }

        if (hasBody) bareWithBody++
        if (reply) bareReply++
        if (others.isNotEmpty()) {
            bareNonBody++
            synchronized(bareNonBodyClasses) {
                for (name in others) if (bareNonBodyClasses.size < 8) bareNonBodyClasses.add(name)
            }
        }

        if (bareRows.size < 8) {
            val index = (root.parent as? ViewGroup)?.indexOfChild(root) ?: -1
            bareRows.add("i=$index " + describeZone(root))
            bareDump = bareRows.joinToString(" | ")
        }
        bareKinds = "bareTotal=$bareTotal withBody=$bareWithBody withReply=$bareReply " +
            "withNonBody=$bareNonBody classes=" +
            synchronized(bareNonBodyClasses) { bareNonBodyClasses.joinToString(",") } +
            " why[noBody=$bareNoBody replyOnly=$bareReplyOnly hidden=$bareHidden " +
            "notReady=$bareNotReady readyBare=$bareReadyBare] sample=[" + bareWhySample + "]"
    }

    /** The first body-class view in a row's candidate zone right now, or null. */
    private fun currentBodyOf(root: ViewGroup): TextView? {
        var found: TextView? = null
        fun walk(view: View) {
            if (found != null) return
            val idName = idNameOf(view)
            val className = view.javaClass.simpleName
            if (idName == HEADER_ID || insideReply(view, root)) return
            if (view is TextView && className == BODY_CLASS_NAME) {
                found = view
                return
            }
            if (view is ViewGroup) for (index in 0 until view.childCount) walk(view.getChildAt(index))
        }
        runCatching { walk(root) }
        return found
    }

    /** One view: class, resource id name, and for text the length and the drawee flag. */
    private fun describeView(view: View): String {
        val idName = runCatching {
            if (view.id != View.NO_ID) view.resources.getResourceEntryName(view.id) else null
        }.getOrNull()
        val text = (view as? TextView)?.text?.toString().orEmpty()
        return view.javaClass.simpleName + (idName?.let { "#$it" } ?: "") +
            if (view is TextView) {
                "(len=${text.length}" + (if (draweeClass?.isInstance(view) == true) ",d" else "") + ")"
            } else {
                ""
            }
    }

    /** How many rows on screen have a bubble right now, and how many do not. Main thread only. */
    private fun refreshNow() {
        if (Looper.myLooper() != Looper.getMainLooper()) return
        if (refreshing) return
        refreshing = true
        try {
            refreshNowInner()
        } finally {
            refreshing = false
        }
    }

    private fun refreshNowInner() {
        var withBubble = 0
        var bare = 0
        var ours = 0
        var lost = 0
        for (root in rows.keys.toList()) {
            if (!root.isAttachedToWindow) continue
            val entry = dressed[root]
            if (entry == null) {
                bare++
                // Only a row that is still bare on a later refresh is worth dumping: one that is bare for a single
                // pass is a row that has just been bound and is about to be dressed.
                rows[root]?.let { if (isNoted(it.messageId)) bareNoted++ }
                val strikes = (bareStrikes[root] ?: 0) + 1
                bareStrikes[root] = strikes
                if (strikes >= 2) captureBare(root)
                continue
            }
            withBubble++
            // Is the view we dressed still the view on screen, and does it still carry our drawable?
            val view = entry.text
            val attached = view.isAttachedToWindow
            val hasOurs = view.background is BubbleDrawable
            if (!attached) {
                detached++
            } else if (hasOurs) {
                alive++
            } else {
                gone++
            }
            val current = currentBodyOf(root)
            if (current != null && current !== view) {
                stale++
                if (staleSample.isEmpty()) {
                    staleSample = "recorded[" + describeView(view) + "] current[" + describeView(current) + "]"
                }
                // The row has replaced its body view. Repair it here and now instead of only noticing it: this is the
                // one place that sees a stale record while the row is on screen.
                val bound = rows[root]
                if (bound != null) {
                    staleFixed.incrementAndGet()
                    dress(root, bound.messageId, current, bound.message)
                }
            }
            if (hasOurs) {
                ours++
            } else {
                lost++
                if (lostSample.isEmpty()) {
                    val bg = entry.text.background?.javaClass?.simpleName ?: "null"
                    val orig = originals[entry.text]?.let { if (it.hadBackground) "some" else "none" } ?: "?"
                    lostSample = describeView(entry.text) + " bg=" + bg + " orig=" + orig
                }
            }
        }
        var allOurs = 0
        var allLost = 0
        for (entry in dressed.values.toList()) {
            if (entry.text.background is BubbleDrawable) allOurs++ else allLost++
        }
        bodyState = "bodyAlive=$alive bodyGone=$gone bodyDetached=$detached bodyStale=$stale bareNoted=$bareNoted"
        nowSnapshot = "dressedNow=$withBubble bareNow=$bare stillOurs=$ours lost=$lost " +
            "tracked=${rows.size} allOurs=$allOurs allLost=$allLost $bodyState"
    }

    fun status(): String {
        val binds = bindsSeen.get()
        val dressedCount = dressedNow.get()
        val bare = (binds - dressedCount).coerceAtLeast(0)
        return buildString {
            append("bubble status: binds=").append(binds)
            append(" dressed=").append(dressedCount)
            append(" bare~=").append(bare)
            append(" pushes=").append(pushes.get())
            append(" revived=push").append(revivedPush.get()).append(",attach").append(revivedAttach.get())
            append(" rechecks=").append(rechecks.get())
            append(" noted=").append(noteCount())
            append(" notes=").append(notesReceived.get())
            append(" notedHits=").append(notedHits.get())
            append(" dressedNoted=").append(dressedNoted.get())
            append(" dressedOld=").append(dressedOld.get())
            append(" bodyHits=").append(bodyHits.get())
            append(" bodyHook=").append(bodyHookState)
            append(" measure[dressed=").append(measureDressed.get())
                .append(" skipped=").append(measureSkipped.get())
                .append(" cap=").append(capApplied.get())
                .append(" capSetting=").append(style.maxWidthFraction)
                .append(" textColour=never-written:").append(textColourSkips.get())
                .append(" mineFrom=").append(
                    when {
                        ownMethod != null -> "method:" + ownMethod.name
                        currentUserBooleanField != null -> "boolean:" + currentUserBooleanField.name
                        authorIdField != null -> "authorId"
                        authorField != null -> "author.id"
                        else -> "none"
                    },
                )
                .append(" scope=").append(style.chats)
                .append(" scopeSkips=").append(scopeSkips.get())
                .append(" align=").append(style.alignMine).append("/").append(style.alignOthers)
                .append(" right=").append(placedRight.get())
                .append(" left=").append(placedLeft.get())
                .append(" side=").append(lastSide)
                .append(" align[").append(alignProbe).append("]")
                .append(" box[").append(BubbleDrawable.boxSample).append("]")
                .append(" sweep[passes=").append(sweepPasses.get())
                .append(" dressed=").append(sweepDressed.get()).append("]")
                .append(" gravSets=").append(gravitySets.get())
                .append(" widthSets=").append(widthSets.get())
                .append(" dxSets=").append(dxSets.get())
                .append(" place[").append(placeSample).append("]")
                .append(" widthMiss=").append(BubbleDrawable.widthMiss)
                .append(" overflow=").append(BubbleDrawable.overflowHits)
                .append(" firstOverflow[").append(BubbleDrawable.overflowSample).append("]")
                .append(" draws=").append(BubbleDrawable.drawRecorded)
                .append("(noLayout=").append(BubbleDrawable.skipNoLayout)
                .append(" noLines=").append(BubbleDrawable.skipNoLines)
                .append(" noGeom=").append(BubbleDrawable.skipGeometry).append(")")
                .append(" edge[minLeft=").append(BubbleDrawable.minLeftSeen.toInt())
                .append(" maxRight=").append(BubbleDrawable.maxRightSeen.toInt())
                .append(" ").append(BubbleDrawable.edgeSample).append("]")
                .append(" flag=").append(style.country.orEmpty().ifEmpty { "none" })
                .append(" textGradient=").append(
                    if (style.textGradientFrom != null && style.textGradientTo != null) "on" else "off",
                )
                .append(" applied=").append(gradientApplied.get())
                .append(" cleared=").append(gradientCleared.get())
                .append(" views=").append(gradientTexts.size)
                .append(" reach=").append(gradientReach.get())
                .append(" pending=").append(gradientPending.get())
                .append(" role=").append(if (style.roleColors) "on" else "off")
                .append(" textScope=").append(style.textScope)
                .append(" sampled=").append(roleSampled.get())
                .append(" sample=").append(roleSample)
                .append("]")
            append(" retries=").append(retriesScheduled.get())
                .append("/").append(retriesFired.get())
                .append("/").append(retriesDressed.get())
            append(" sweep[ran=").append(sweeps.get())
                .append(" dressed=").append(sweptDressed.get())
                .append(" noBody=").append(sweptNoBody.get())
                .append(" noMessage=").append(sweptNoMessage.get())
                .append(" found=").append(sweptFound.get())
                .append(" scanned=").append(sweptScanned.get())
                .append(" skipDressed=").append(sweptSkipDressed.get())
                .append(" stale=").append(sweptStale.get())
                .append("] rowMessage=").append(rowMessageProbe)
            append(" img[have=").append(imgHave.get())
                .append(" loading=").append(imgLoading.get())
                .append(" none=").append(imgNone.get())
                .append("]")
            append(" draweeMethods=[").append(draweeMethods).append("]")
            append(" row0=[").append(rowSample).append("]")
            append(" rowL=[").append(rowLateSample).append("]")
            append(" pick0=[").append(pickSample).append("]")
            append(" ").append(nowSnapshot)
            append(" revived=note").append(revivedNote.get())
            append(" bubbleStyle=").append(if (hasBubbleStyleField) "yes" else "no")
            append(" ids[bound=").append(boundSample).append(",noted=").append(notedSample).append("]")
            append(" rejects[drawee=").append(rejects.get(REJECT_DRAWEE))
            append(" hidden=").append(rejects.get(REJECT_HIDDEN))
            append(" parent=").append(rejects.get(REJECT_PARENT))
            append(" empty=").append(rejects.get(REJECT_EMPTY))
            append(" time=").append(rejects.get(REJECT_TIME))
            append(" reply=").append(rejects.get(REJECT_REPLY))
            append(" outside=").append(rejects.get(REJECT_OUTSIDE))
            append(" header=").append(rejects.get(REJECT_HEADER))
            append("] pickedClass=").append(pickedClass)
            append(" noCandCount=").append(noCandCount.get())
            append(" dressCalls=").append(dressCalls.get())
            append(" dressIds=").append(synchronized(dressedIds) { dressedIds.size })
            append(" cachedHits=").append(cachedHits.get())
            append(" nullPicks=").append(nullPicks.get())
            append(" restores=").append(restores.get())
            append(" restoreCauses[switch=").append(restoreSwitch.get())
            append(" disabled=").append(restoreDisabled.get()).append("]")
            append(" replyOnly=").append(replyOnly.get())
            append(" replyId=[").append(replyIdSample).append("]")
            append(" bareKinds[").append(bareKinds).append("]")
            append(" staleFixed=").append(staleFixed.get())
            append(" textHits=").append(textHits.get())
            append(" replySkipped=").append(replyBodiesSkipped.get())
            append(" draw0=[").append(BubbleDrawable.drawSample).append("]")
            append(" dressed0=[").append(dressedDump).append("]")
            append(" bare=[").append(bareDump).append("]")
            append(" staleSample=[").append(staleSample).append("]")
            append(" lostSample=[").append(lostSample).append("]")
            append(" bodyViews[seen=").append(bodySeen.get())
            append(" hidden=").append(bodyRejects.get(REJECT_HIDDEN))
            append(" empty=").append(bodyRejects.get(REJECT_EMPTY))
            append(" reply=").append(bodyRejects.get(REJECT_REPLY))
            append(" time=").append(bodyRejects.get(REJECT_TIME))
            append(" parent=").append(bodyRejects.get(REJECT_PARENT))
            append(" outside=").append(bodyRejects.get(REJECT_OUTSIDE))
            append(" bindExits[object=").append(bindExits.get(0))
            append(" arg=").append(bindExits.get(1))
            append(" id=").append(bindExits.get(2))
            append(" noText=").append(bindExits.get(3))
            append("] bodyField=").append(bodyField?.name ?: "none")
            append(" bodySample='").append(bodySample).append("'")
            append(" strings=").append(stringFields.joinToString(",") { it.name })
            append(" attach=").append(attachState)
            if (outsideSample.isNotEmpty()) append(" outsideSample[").append(outsideSample).append("]")
            if (noCandSample.isNotEmpty()) append(" noCand[").append(noCandSample).append("]")
        }
    }

    /**
     * Installs one child-attach listener on the chat list, found by climbing from a row. Every time a row comes on
     * screen it gets one more look, which is the event-driven second chance a skipped row needs. No timer, no loop.
     */
    /**
     * Watches a row's own attach event.
     *
     * The chat list's child-attach listener could not be installed (the list's add method is not visible through
     * reflection on this client), so the plugin uses the row's own attach callback instead: same event, plain Android
     * API, no proxy, no androidx type. A row that binds while detached is checked again the moment it comes on screen.
     */
    /**
     * One pass over the rows on screen, dressing any row that has a visible body with text and no bubble.
     *
     * Throttled: it runs at most once every [SWEEP_INTERVAL_MS] however many binds arrive, so scrolling cannot turn it
     * into work per row. It never sets padding, never requests layout, and never touches a row that already has a
     * record. A row it cannot find a body for is remembered and skipped until the map is cleared, so a media row costs
     * one walk, not one per sweep.
     */
    private fun sweepSoon() {
        val now = android.os.SystemClock.uptimeMillis()
        if (now - lastSweepAt < SWEEP_INTERVAL_MS) return
        lastSweepAt = now
        if (sweepPending) return
        sweepPending = true
        mainHandler.post {
            sweepPending = false
            runCatching { sweepRows() }
        }
    }

    private fun sweepRows() {
        if (Looper.myLooper() != Looper.getMainLooper()) return
        // Nothing to sweep while the plugin is off: render() restores every row, so a sweep would only fight it.
        if (!style.enabled || disposed) return
        sweeps.incrementAndGet()
        undressedLeft = 0
        if (sweeps.get() % 4 == 0) sweepMiss.clear()

        // Rows are found by climbing from the rows we know and looking at each ancestor's children. The ancestor of a
        // row is not always the list itself - a wrapper layout can sit between - so one level of descent is allowed,
        // and a view already looked at is never looked at twice.
        val seen = java.util.IdentityHashMap<View, Boolean>()
        var scanned = 0
        for (known in rows.keys.toList()) {
            var node: ViewParent? = known.parent
            var depth = 0
            while (node is ViewGroup && depth < SWEEP_CLIMB) {
                scanned += scanChildren(node, seen)
                if (scanned > SWEEP_MAX_SCAN) break
                node = node.parent
                depth++
            }
            if (scanned > SWEEP_MAX_SCAN) break
        }
        sweptScanned.addAndGet(scanned)
        // A row that is on screen and still undressed is worth another pass, because nothing else may come along: a row
        // bound before the plugin started never fires an event again. The chain is bounded and stops as soon as a pass
        // leaves nothing undressed.
        if (undressedLeft > 0 && sweepChain < SWEEP_CHAIN_MAX) {
            sweepChain++
            mainHandler.postDelayed({ sweepSoon() }, SWEEP_INTERVAL_MS)
        } else if (undressedLeft == 0) {
            sweepChain = 0
        }
    }

    /** One ancestor's children: a row is dressed here, a wrapper is opened one level and its rows are dressed. */
    private fun scanChildren(parent: ViewGroup, seen: java.util.IdentityHashMap<View, Boolean>): Int {
        var scanned = 0
        var undressed = 0
        for (index in 0 until parent.childCount) {
            val child = parent.getChildAt(index) ?: continue
            if (seen.put(child, true) != null) continue
            scanned++
            if (child.javaClass.name == MESSAGE_VIEW) {
                if (child is ViewGroup && !dressSweptRow(child) && child.isAttachedToWindow) undressed++
                continue
            }
            // One wrapper level, and only a small one: a row's own container, never a big list.
            if (child is ViewGroup && child.childCount in 1..SWEEP_WRAPPER_CHILDREN) {
                for (inner in 0 until child.childCount) {
                    val grandchild = child.getChildAt(inner) ?: continue
                    if (seen.put(grandchild, true) != null) continue
                    scanned++
                    if (grandchild.javaClass.name == MESSAGE_VIEW && grandchild is ViewGroup &&
                        !dressSweptRow(grandchild) && grandchild.isAttachedToWindow
                    ) {
                        undressed++
                    }
                }
            }
        }
        undressedLeft += undressed
        return scanned
    }

    /** A row that was never bound: dress it from the body view it is already showing. */
    private fun dressSweptRow(row: ViewGroup): Boolean {
        sweptFound.incrementAndGet()
        if (!row.isAttachedToWindow) return false
        if (sweepMiss.containsKey(row)) return false

        val body = currentBodyOf(row)

        // A record is not proof that the row is dressed. A recycled row keeps the record of the view it used to hold,
        // and a record whose body view was replaced leaves the row bare with nothing left to repair it. That check is
        // what the sweep was missing: it returned on `dressed[row] != null` for every row it found, which is why 457
        // rows were seen and none were dressed.
        val entry = dressed[row]
        if (entry != null) {
            val current = body
            val stale = current != null && (current !== entry.text || current.background !is BubbleDrawable)
            if (!stale) {
                sweptSkipDressed.incrementAndGet()
                return false
            }
            sweptStale.incrementAndGet()
        }

        if (body == null || body.visibility != View.VISIBLE || body.text.isNullOrEmpty()) {
            sweptNoBody.incrementAndGet()
            // Only a row with no body view at all is remembered: an empty body is a row still filling in.
            if (body == null) sweepMiss[row] = true
            return false
        }

        val message = rowMessageOf(row)
        val id = message?.let { msg -> runCatching { idField.get(msg) as? String }.getOrNull() }
        if (message == null || id == null) sweptNoMessage.incrementAndGet()
        if (message != null && id != null) {
            val text = bodyField?.let { field ->
                runCatching { field.get(message) as? String }.getOrNull()
            }?.takeIf { it.isNotEmpty() }
            rows[row] = Bound(id, message, text)
        }
        // A blank id is only a placeholder: the row's own bind, when it comes, replaces this record with the real
        // message, so a wrong colour on his own row heals itself on the next bind.
        dress(row, id ?: "", body, message)
        sweptDressed.incrementAndGet()
        return true
    }

    /**
     * Finds the field that holds a row's message by identity, using a row whose message we already have.
     *
     * The type probe at start found nothing on his build, so the type cannot be relied on. A row we bound hands us the
     * exact object, so the first field on the row (or any superclass) whose value is that same object is the field, no
     * matter what its declared type is.
     */
    private fun discoverRowMessageField(row: ViewGroup, message: Any) {
        if (rowMessageField != null) return
        var cls: Class<*>? = row.javaClass
        while (cls != null && cls != Any::class.java) {
            for (field in cls.declaredFields) {
                if (field.type.isPrimitive) continue
                val value = runCatching {
                    field.isAccessible = true
                    field.get(row)
                }.getOrNull() ?: continue
                if (value === message) {
                    rowMessageField = field
                    rowMessageProbe = cls.simpleName + "." + field.name + " (identity)"
                    log.i { "row message field found by identity: $rowMessageProbe" }
                    return
                }
            }
            cls = cls.superclass
        }
    }

    /**
     * The bubble is applied here, inside the text view's own measure pass.
     *
     * This is the whole point of this test build: at this moment the view exists, it is the view being drawn for this
     * row, and the row's decision was recorded at bind. No sweep, no waiting for the body, no timer.
     */
    private fun beforeMeasure(param: XC_MethodHook.MethodHookParam) {
        if (measuring) return
        val text = param.thisObject as? TextView ?: return
        if (text.javaClass.simpleName != BODY_CLASS_NAME) return
        if (!style.enabled || disposed) return
        val root = rowOf(text) ?: return
        val bound = rows[root] ?: return
        if (insideReply(text, root)) return

        // The side is asserted here as well as at dress: the client sets this view's gravity on its own bind, so a
        // row that was placed once can quietly go back to the client's alignment. Doing it before the measure means the
        // text is laid out on the side the setting asks for, every time.
        applySideGravity(text, wantsRight(isOwnRow(root)))

        val entry = dressed[root]
        if (entry != null && entry.messageId == bound.messageId && entry.text === text &&
            entry.styleVersion == styleVersion
        ) {
            measureSkipped.incrementAndGet()
            return
        }

        measuring = true
        try {
            dress(root, bound.messageId, text, bound.message)
            measureDressed.incrementAndGet()
        } finally {
            measuring = false
        }
    }

    /**
     * Their width cap: re-measure once at AT_MOST that fraction of the row, so a long message wraps instead of running
     * under the opposite edge. Off unless the style sends `maxWidth`, because turning it on re-wraps long messages.
     */
    private fun afterMeasure(param: XC_MethodHook.MethodHookParam) {
        val text = param.thisObject as? TextView ?: return
        if (text.javaClass.simpleName != BODY_CLASS_NAME) return

        // The text gradient is refreshed here, before anything else and whatever the width cap is set to: this is the
        // one moment the view's measured width is known, and a row that was dressed before the gradient existed only
        // gets it when it measures. Leaving this behind the cap's early return was why only 11 of 25 rows carried it.
        applyTextGradient(text)

        // Placement is refreshed on every measure as well as on every layout change: a container that moved a row does
        // not always report a layout change, and the translation has to be right before the row is drawn. Only once the
        // view has a width, so a view that is still 0 wide can never be thrown to the edge.
        if (text.width > 0) {
            val placeRoot = rowOf(text)
            val placeEntry = placeRoot?.let { dressed[it] }
            if (placeRoot != null && placeEntry != null && placeEntry.text === text) {
                applyPlacement(placeRoot, text, isOwn(placeEntry))
            }
        }

        val cap = style.maxWidthFraction
        if (cap <= 0f || cap >= 1f) return
        if (measuring) return
        val root = rowOf(text) ?: return
        if (rows[root] == null || insideReply(text, root)) return

        // The text has just been measured: this is where a gradient is rebuilt for the width it now has.
        applyTextGradient(text)

        val args = param.args
        val heightSpec = args[1] as Int
        val available = View.MeasureSpec.getSize(args[0] as Int)
        val rowWidth = root.width.takeIf { it > 0 } ?: text.resources.displayMetrics.widthPixels
        val limit = (rowWidth * cap).toInt()
        if (available <= 0 || limit <= 0 || available <= limit) return

        measuring = true
        try {
            onMeasureMethod?.invoke(
                text,
                View.MeasureSpec.makeMeasureSpec(limit, View.MeasureSpec.AT_MOST),
                heightSpec,
            )
            capApplied.incrementAndGet()
        } catch (e: Throwable) {
            log.i { "cap failed: $e" }
        } finally {
            measuring = false
        }
    }

    /** True when the message belongs to a server rather than a DM. */
    private fun inGuild(message: Any?): Boolean {
        if (message == null) return false
        val value = runCatching { guildIdGetter?.invoke(message) }.getOrNull() ?: return false
        return when (value) {
            is Number -> value.toLong() != 0L
            is String -> value.isNotEmpty() && value != "0"
            else -> value.toString().let { it.isNotEmpty() && it != "0" }
        }
    }

    /** True when the row's message is the user's own. Uses the same authorship rule as placement. */
    private fun isOwnRow(root: ViewGroup): Boolean {
        val entry = dressed[root]
        if (entry != null) return isOwn(entry)
        val bound = rows[root] ?: return false
        ownMethod?.let { method ->
            runCatching { method.invoke(bound.message) as? Boolean }.getOrNull()?.let { return it }
        }
        val authorId = authorIdOf(bound.message) ?: return false
        val meId = style.meId?.takeIf { it.isNotEmpty() } ?: nativeUserId()?.toString() ?: return false
        return authorId != 0L && authorId.toString() == meId
    }

    /**
     * Sets the text's own alignment for one side, keeping the view's vertical gravity.
     *
     * Gravity is absolute, but alignment is not: `Gravity.RIGHT` becomes `ALIGN_OPPOSITE`, which for a right-to-left
     * paragraph is the LEFT edge. His messages are Arabic, so asking for the right edge with RIGHT gravity put the text
     * on the left - the same complaint as "Mine is Right and the text sits on the left". The gravity is therefore
     * chosen from the paragraph's own direction, so that the edge the text lands on is the edge the setting asks for:
     * an RTL paragraph is pushed right with LEFT gravity, an LTR one with RIGHT gravity.
     *
     * The paragraph direction is read from the layout, which only exists after the first measure. Before that this
     * returns without changing anything, and the next measure sets it.
     */
    private fun applySideGravity(text: TextView, right: Boolean) {
        val rtl = paragraphIsRtl(text) ?: return
        val original = gravitySaved.getOrPut(text) { text.gravity }
        val vertical = original and Gravity.VERTICAL_GRAVITY_MASK
        val target = vertical or if (right != rtl) Gravity.RIGHT else Gravity.LEFT
        if (text.gravity != target) {
            text.gravity = target
            gravitySets.incrementAndGet()
        }
        alignProbe = "side=" + (if (right) "RIGHT" else "LEFT") + " para=" + (if (rtl) "rtl" else "ltr") +
            " grav=" + (if ((target and Gravity.HORIZONTAL_GRAVITY_MASK) == Gravity.RIGHT) "RIGHT" else "LEFT")
    }

    /** Whether the first paragraph of this text runs right to left, or null while there is no layout to ask. */
    private fun paragraphIsRtl(text: TextView): Boolean? {
        val layout = text.layout ?: return null
        if (layout.lineCount == 0) return null
        return runCatching { layout.getParagraphDirection(0) == android.text.Layout.DIR_RIGHT_TO_LEFT }.getOrNull()
    }

    /** Whether this message should carry a bubble at all, from the scope setting. */
    private fun inScope(message: Any?): Boolean = when (style.chats) {
        "dms" -> !inGuild(message)
        "servers" -> inGuild(message)
        else -> true
    }

    /**
     * No side: every message is laid out on the left, the way stock Discord lays a message out.
     *
     * His instruction: drop the right/left distinction entirely. The setting is still parsed so the payload is
     * unchanged, but it no longer decides anything - the text is drawn at the left edge of its own block for every row,
     * Arabic and Latin alike, and the pill wraps the text where it is.
     */
    private fun wantsRight(mine: Boolean): Boolean = false

    /**
     * Puts a row on the side the setting asks for, and never outside the chat.
     *
     * The view is moved as a whole - text and bubble together - because the bubble is drawn from the text's own layout
     * lines: anything that moves the bubble without moving the text puts the words outside their bubble, and anything
     * that moves the text without moving the bubble cuts the words at the screen edge.
     *
     * The numbers come from where the views actually are on screen, at this moment: the window's own bounds and the
     * row's bounds, intersected. A row whose container has already pushed it past the edge is pulled back by a
     * negative translation, which is what makes this hold whatever the container does.
     *
     * A view that cannot fit at all is narrowed once, and only then: a view that already fits is never resized, since a
     * layout change on a row that is on screen is what blanked rows before.
     */
    private fun applyPlacement(root: ViewGroup, text: TextView, mine: Boolean) {
        if (root.width <= 0) return

        // Left, always: an Arabic paragraph is aligned to the left edge by asking for the gravity that resolves to
        // ALIGN_LEFT for its own direction, and a Latin one by the other. That is the only thing this pass decides.
        applySideGravity(text, false)

        // Nothing is moved. A translation was only ever needed to push a row to the right edge, and there is no right
        // edge any more.
        if (text.translationX != 0f) {
            text.translationX = 0f
            dxSets.incrementAndGet()
        }

        lastSide = "LEFT"
        placeSample = "textW=" + text.width + " rowW=" + root.width + " dx=0 side=left"
        placedLeft.incrementAndGet()
    }

    /**
     * Paints the message text with a horizontal gradient, from the first character to the last, across the block.
     *
     * The shader lives in the view's own coordinates and runs the full width of the text block, so a multi-line message
     * continues one gradient instead of restarting on each line. It is rebuilt whenever the width it was built for
     * changes - the measure hook calls this after every measure - so it never stretches from a stale width.
     *
     * `setTextColor` is never called: the colour a message has today is left exactly as it is, and this only adds a
     * shader on top of the text paint. Clearing it puts the paint back to the colour that was already there.
     */
    /**
     * Whether the custom text colour may paint this text view.
     *
     * The row the view belongs to answers, so a recycled view cannot be painted on the previous
     * row's answer; the recorded map is only the fallback for a view that is not in a row any more.
     */
    private fun textIsOwn(text: TextView): Boolean {
        val entry = rowOf(text)?.let { dressed[it] }
        if (entry != null && entry.text === text) return isOwn(entry)
        return mineTexts[text] == true
    }

    private fun applyTextGradient(text: TextView) {
        val from = style.textGradientFrom
        val to = style.textGradientTo
        if (from == null || to == null || !style.enabled) {
            clearTextGradient(text)
            return
        }
        // The custom colour is a shader over the message paint, so it covers the colour the row
        // already had. Unless the scope says everyone, it is only painted on the reader's own
        // messages: another author keeps the role colour another plugin gave them.
        if (!TextScope.paints(style.textScope, textIsOwn(text))) {
            clearTextGradient(text)
            return
        }
        val width = maxOf(text.width, text.measuredWidth)
        if (width <= 0) return

        val key = from * 31 + to * 31 + width
        if (gradientTexts[text] == key && text.paint.shader != null) return

        val shader = android.graphics.LinearGradient(
            0f, 0f, width.toFloat(), 0f, from, to, android.graphics.Shader.TileMode.CLAMP,
        )
        text.paint.shader = shader
        gradientTexts[text] = key
        gradientApplied.incrementAndGet()
        text.invalidate()
    }

    /**
     * Reaches every text view this plugin tracks, right now: applies the gradient when the style has one, clears it
     * when the style has none. Called on every style push, so turning the gradient on or off does not wait for a row to
     * be recycled, and changing the two colours repaints what is already on screen.
     */
    private fun refreshGradients() {
        val wanted = style.textGradientFrom != null && style.textGradientTo != null && style.enabled
        val targets = LinkedHashSet<TextView>()
        targets.addAll(gradientTexts.keys.toList())
        for (entry in dressed.values.toList()) targets.add(entry.text)
        var pending = 0
        for (text in targets) {
            if (wanted && TextScope.paints(style.textScope, textIsOwn(text))) {
                if (maxOf(text.width, text.measuredWidth) <= 0) pending++
                applyTextGradient(text)
            } else {
                clearTextGradient(text)
            }
        }
        gradientReach.set(targets.size)
        gradientPending.set(pending)
    }

    /** Puts the plain paint back, but only if this plugin was the one that put a shader on it. */
    private fun clearTextGradient(text: TextView) {
        if (gradientTexts.remove(text) == null) return
        text.paint.shader = null
        gradientCleared.incrementAndGet()
        text.invalidate()
    }

    /** One layout listener per text view: the row's width is only known after it is laid out. */
    private fun watchTextLayout(text: TextView, root: ViewGroup) {
        if (alignWatched.containsKey(text)) return
        alignWatched[text] = true
        text.addOnLayoutChangeListener { view, _, _, _, _, _, _, _, _ ->
            runCatching {
                val row = rowOf(view) ?: return@runCatching
                val entry = dressed[row] ?: return@runCatching
                if (entry.text !== view) return@runCatching
                applyPlacement(row, view as TextView, isOwn(entry))
            }
        }
    }

    /** The colour Discord painted this row's author name in, or null for the default grey or a missing name. */
    private fun authorNameColorOf(row: ViewGroup): Int? {
        var found: TextView? = null
        fun walk(view: View) {
            if (found != null) return
            if (view is TextView && idNameOf(view) == AUTHOR_NAME_ID) {
                found = view
                return
            }
            if (view is ViewGroup) for (index in 0 until view.childCount) walk(view.getChildAt(index))
        }
        runCatching { walk(row) }
        val colour = found?.currentTextColor ?: return null
        if (android.graphics.Color.alpha(colour) < 128) return null
        val hsv = FloatArray(3)
        android.graphics.Color.colorToHSV(colour, hsv)
        if (hsv[1] < 0.15f) return null
        return colour or 0xFF000000.toInt()
    }

    /** One sample per author, and their rows repaint when the colour arrives. */
    private fun sampleRoleColor(root: ViewGroup, authorId: Long?) {
        if (!style.roleColors || authorId == null) return
        if (roleColors.containsKey(authorId)) return
        val colour = authorNameColorOf(root) ?: return
        roleColors[authorId] = colour
        roleSampled.incrementAndGet()
        if (roleSample.isEmpty()) {
            roleSample = authorId.toString() + "=#" + Integer.toHexString(colour).uppercase()
        }
        for (entry in dressed.values.toList()) if (entry.authorId == authorId) render(entry)
    }

    private fun rowMessageOf(row: ViewGroup): Any? {
        rowMessageField?.let { field -> runCatching { field.get(row) }.getOrNull()?.let { return it } }
        rowMessageGetter?.let { getter -> runCatching { getter.invoke(row) }.getOrNull()?.let { return it } }
        return null
    }

    private fun watchRow(root: ViewGroup) {
        if (watched.containsKey(root)) return
        watched[root] = true
        attachState = "row"
        if (root.isAttachedToWindow) return
        root.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(view: View) {
                view.removeOnAttachStateChangeListener(this)
                onRowAttached(root)
            }

            override fun onViewDetachedFromWindow(view: View) = Unit
        })
    }

    /** A row just came on screen. If it was bound but never dressed, dress it now. */
    private fun onRowAttached(root: ViewGroup) {
        val bound = rows[root] ?: return
        if (dressed[root] != null) return
        rechecks.incrementAndGet()
        val chosen = select(root, bound.body, relaxed = isNoted(bound.messageId)) ?: return
        dress(root, bound.messageId, chosen, bound.message)
        revivedAttach.incrementAndGet()
    }

    /**
     * The JS row hook reports message ids here, in batches.
     *
     * `RowManager.prototype.generate` builds every chat row in every channel before any text view exists, so an id in
     * this set is a message row for certain. A bound row whose id is in the set is dressed without the body text having
     * to prove anything, which is the path that was dropping rows. Rows already on screen get their chance immediately.
     */
    fun noteRows(json: String?) {
        val ids = parseIds(json)
        if (ids.isEmpty()) return

        synchronized(noteLock) {
            for (id in ids) {
                noteIds.remove(id)
                noteIds.add(id)
            }
            while (noteIds.size > MAX_NOTE_IDS) {
                val oldest = noteIds.iterator()
                if (!oldest.hasNext()) break
                oldest.next()
                oldest.remove()
            }
        }
        notesReceived.addAndGet(ids.size)

        mainHandler.post {
            var dressed = 0
            for ((root, bound) in rows.entries.toList()) {
                if (dressedOf(root) != null) continue
                if (!isNoted(bound.messageId)) continue
                val chosen = select(root, null, relaxed = true) ?: continue
                dress(root, bound.messageId, chosen, bound.message)
                revivedNote.incrementAndGet()
                dressed++
            }
            refreshNow()
            if (dressed > 0) log.i { "noteRows dressed=$dressed of ${ids.size} ids" }
        }
    }

    private fun dressedOf(root: ViewGroup): Dressed? = dressed[root]

    private fun parseIds(json: String?): List<String> {
        if (json.isNullOrBlank()) return emptyList()
        return runCatching {
            val array = JSONArray(json)
            (0 until array.length()).mapNotNull { index -> array.optString(index, null)?.takeIf { it.isNotEmpty() } }
        }.getOrElse { emptyList() }
    }

    private fun isNoted(id: String): Boolean = synchronized(noteLock) { id in noteIds }

    private fun noteCount(): Int = synchronized(noteLock) { noteIds.size }

    // --- the light sweep -------------------------------------------------------------------------

    /**
     * The activity the sweep walks. A screen that was already laid out when the plugin started, or when he toggled it
     * on, holds rows that will never fire a bind or a measure again - nothing asks them to. The real plugin covered
     * those with a sweep every 400 ms for as long as it ran; this keeps a light version of it: a handful of passes
     * after start, which stop by themselves once they are done, so nothing keeps running in the background.
     */
    private var activityRef: java.lang.ref.WeakReference<android.app.Activity>? = null
    private var sweepHandler: Handler? = null
    private val sweepPasses = AtomicInteger()
    private val sweepDressed = AtomicInteger()

    fun attachActivity(activity: android.app.Activity?) {
        if (activity == null) return
        activityRef = java.lang.ref.WeakReference(activity)
        startSweep()
    }

    private fun startSweep() {
        val handler = sweepHandler ?: Handler(Looper.getMainLooper()).also { sweepHandler = it }
        val pass = object : Runnable {
            override fun run() {
                if (disposed) return
                val dressedNow = runCatching { sweepOnce() }.getOrDefault(0)
                sweepPasses.incrementAndGet()
                sweepDressed.addAndGet(dressedNow)
                if (sweepPasses.get() < LIGHT_SWEEP_PASSES) handler.postDelayed(this, LIGHT_SWEEP_INTERVAL_MS)
            }
        }
        handler.postDelayed(pass, LIGHT_SWEEP_INTERVAL_MS)
    }

    /** One pass over what is on screen: dress every body view whose row is not dressed for its message yet. */
    private fun sweepOnce(): Int {
        val decor = activityRef?.get()?.window?.decorView ?: return 0
        val bodies = ArrayList<TextView>(32)
        collectBodies(decor, bodies, 0)
        var dressedNow = 0
        for (view in bodies) {
            if (disposed) break
            val root = rowOf(view) ?: continue
            val entry = dressed[root]
            if (entry != null && entry.text === view) continue
            val bound = rows[root]
            val message = bound?.message
                ?: rowMessageField?.let { field -> runCatching { field.get(root) }.getOrNull() }
                ?: continue
            val id = bound?.messageId
                ?: idField?.let { field -> runCatching { field.get(message) as? String }.getOrNull() }
                ?: continue
            if (insideReply(view, root)) continue
            if (bound == null) rows[root] = Bound(id, message, null)
            dress(root, id, view, message)
            dressedNow++
        }
        return dressedNow
    }

    private fun collectBodies(view: View, out: MutableList<TextView>, depth: Int) {
        if (depth > LIGHT_SWEEP_MAX_DEPTH || out.size >= LIGHT_SWEEP_MAX_VIEWS) return
        if (view is TextView) {
            if (view.javaClass.simpleName == BODY_CLASS_NAME) out.add(view)
            return
        }
        if (view is ViewGroup) {
            for (index in 0 until view.childCount) collectBodies(view.getChildAt(index), out, depth + 1)
        }
    }

    fun dispose() {
        disposed = true
        runCatching { sweepHandler?.removeCallbacksAndMessages(null) }
        sweepHandler = null
        for (unhook in unhooks) unhook.unhook()
        watched.clear()
        mainHandler.post {
            for (text in originals.keys.toList()) restore(text)
            dressed.clear()
            for (root in retries.keys.toList()) retries[root]?.let { removeRetry(root, it) }
            retries.clear()
            rows.clear()
            originals.clear()
            BubbleImages.clear()
        }
    }
}

private fun dp(context: Context, value: Float): Float = value * context.resources.displayMetrics.density

/** The fill's alpha 0..255 from the style's fillOpacity (1 = solid). Same scale the colours use. */
private fun fillAlphaOf(opacity: Float): Int = (0xFF * opacity.coerceIn(0f, 1f)).toInt()

/** Applies [opacity] (0..1) to a colour's own alpha. */
private fun withOpacity(color: Int, opacity: Float): Int {
    val alpha = (((color ushr 24) and 0xFF) * opacity.coerceIn(0f, 1f)).toInt()
    return (alpha shl 24) or (color and 0x00FFFFFF)
}

private const val TEXT_DARK = 0xFF111111.toInt()
private const val TEXT_LIGHT = 0xFFFFFFFF.toInt()

/** White or near-black, whichever reads better on [background]. */
private fun readableOn(background: Int): Int = readableOnGradient(intArrayOf(background))

/** White or near-black, whichever reads on every stop of a gradient. */
private fun readableOnGradient(stops: IntArray): Int {
    var dark = Double.MAX_VALUE
    var light = Double.MAX_VALUE
    for (stop in stops) {
        dark = minOf(dark, contrastRatio(TEXT_DARK, stop))
        light = minOf(light, contrastRatio(TEXT_LIGHT, stop))
    }
    return if (dark >= light) TEXT_DARK else TEXT_LIGHT
}

private fun contrastRatio(a: Int, b: Int): Double {
    val first = relativeLuminance(a)
    val second = relativeLuminance(b)
    return (maxOf(first, second) + 0.05) / (minOf(first, second) + 0.05)
}

private fun relativeLuminance(color: Int): Double {
    fun channel(value: Int): Double {
        val fraction = value / 255.0
        return if (fraction <= 0.03928) fraction / 12.92 else Math.pow((fraction + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * channel((color shr 16) and 0xFF) +
        0.7152 * channel((color shr 8) and 0xFF) +
        0.0722 * channel(color and 0xFF)
}

/** The signed-in user's id from Discord's own user store, when this build exposes it. */
private fun resolveCurrentUserId(classLoader: ClassLoader): Long? {
    val users = runCatching {
        classLoader.loadClass("com.discord.stores.StoreStream").getMethod("getUsers").invoke(null)
    }.getOrNull() ?: return null

    runCatching {
        (users.javaClass.getMethod("getMeId").invoke(users) as? Number)?.toLong()
    }.getOrNull()?.let { return it }

    return runCatching {
        val me = users.javaClass.getMethod("getMe").invoke(users) ?: return@runCatching null
        (me.javaClass.getMethod("getId").invoke(me) as? Number)?.toLong()
    }.getOrNull()
}

private inline fun Method.hook(
    crossinline before: (XC_MethodHook.MethodHookParam) -> Unit = {},
    crossinline after: (XC_MethodHook.MethodHookParam) -> Unit = {},
): XC_MethodHook.Unhook = XposedBridge.hookMethod(this, object : XC_MethodHook() {
    override fun beforeHookedMethod(param: MethodHookParam) = before(param)
    override fun afterHookedMethod(param: MethodHookParam) = after(param)
})
