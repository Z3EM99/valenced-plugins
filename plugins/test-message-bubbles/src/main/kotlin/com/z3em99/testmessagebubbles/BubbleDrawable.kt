package com.z3em99.testmessagebubbles

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Shader
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.view.View
import android.widget.TextView

/**
 * A rounded bubble drawn behind a [TextView], sized to the text it actually shows.
 *
 * A plain [android.graphics.drawable.GradientDrawable] fills the whole view, so a message row whose text view is
 * match_parent turns into a bar across the screen. This drawable asks the view's [android.text.Layout] where each
 * line sits, clamps those extents to the view's content box (a clipped line must not push the bubble past the text),
 * and covers the union grown by the horizontal and vertical padding. That keeps the bubble hugging the text, with padding on all four sides, and
 * keeps the row's own alignment instead of centring anything.
 */
internal class BubbleDrawable(
    private val host: TextView,
    val color: Int,
    /** Gradient stops, first to last; null draws a solid fill in [color]. */
    private val gradientColors: IntArray? = null,
    private val gradientAngle: Float = 0f,
    /** Identifies the gradient and the pattern in the reuse check. */
    val gradientKey: Int = 0,
    /** Drawn style id, empty for a plain fill. */
    /** Picture to fill the pill with; null falls back to the colour or gradient. */
    private val image: Bitmap? = null,
    private val patternId: String = "",
    private val patternColor: Int = 0,
    private val radiusDp: Float,
    private val strokeColor: Int,
    private val strokeWidthDp: Float,
    private val insetX: Float,
    private val insetY: Float,
    /** Which style version drew this; used to skip rebuilding it when nothing changed. */
    val styleVersion: Int = 0,
    /** Fill alpha 0..255, from the same fillOpacity the colours use. Only a picture fill needs it: a shader ignores
     * the paint colour's own alpha. */
    val fillAlpha: Int = 255,
    /** A picture is configured but its bitmap is not here yet. Nothing is drawn at all in that state. */
    val imageLoading: Boolean = false,
    /** Two-letter country code to paint as a flag; empty means no flag. */
    val flagCode: String = "",
    /**
     * The row this bubble lives in, asked for at draw time, and the margin to keep from its edges.
     *
     * A width captured when the row was dressed was 0 for every row that had not been laid out yet, and those rows were
     * then drawn with no limit at all - which is how bubbles reached the screen edge while the status line reported
     * every recorded draw inside it. The row is asked every time it is drawn instead.
     */
    val rowWidthOf: (() -> Int)? = null,
    /**
     * The row view itself, so its position on screen is known. The text view is not necessarily at the row's left
     * edge, and a clamp that assumed it was left the bubble short by that indent - which is how a bubble could be
     * recorded inside the row and still be painted past the screen's edge.
     */
    val rowOf: (() -> View?)? = null,
    val edgeMarginPx: Float = 0f,
) : Drawable() {
    companion object {
        /** One line describing the first patterned draw, for the status line. */
        @Volatile
        var drawSample: String = ""

        /** Draws whose bubble was painted outside the row. Nothing corrects them any more, so this must stay 0. */
        @Volatile
        var overflowHits: Int = 0

        /** The first overflow, for the status line. Empty while everything lands inside the row. */
        @Volatile
        var overflowSample: String = ""

        /** Every draw that ended before the bubble was measured, counted so no row can be missing from the record. */
        @Volatile
        var skipNoLayout: Int = 0

        @Volatile
        var skipNoLines: Int = 0

        @Volatile
        var skipGeometry: Int = 0

        /** The tallest block drawn, so the status line can prove the bubble's height covers its last line. */
        @Volatile
        var boxSample: String = ""

        private var boxLines: Int = 0

        /** Draws where the view's width and its Layout's width disagreed. Must stay 0. */
        @Volatile
        var widthMiss: Int = 0

        /** Draws that reached the record. Together with the three skips this accounts for every draw. */
        @Volatile
        var drawRecorded: Int = 0

        /** The furthest right and left any bubble has been drawn, in the row's coordinates. */
        @Volatile
        var maxRightSeen: Float = 0f

        @Volatile
        var minLeftSeen: Float = Float.MAX_VALUE

        /** The worst case, for the status line: row width, offset and the edges it produced. */
        @Volatile
        var edgeSample: String = ""

        private var captured = false
    }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val rect = RectF()
    private val density = host.resources.displayMetrics.density
    private val bounds = FloatArray(4)
    private val hostPos = IntArray(2)
    private val rowPos = IntArray(2)

    override fun draw(canvas: Canvas) {
        val layout = host.layout
        if (layout == null) {
            skipNoLayout++
            return
        }
        if (layout.lineCount == 0) {
            skipNoLines++
            return
        }

        val contentLeft = host.totalPaddingLeft.toFloat()
        val contentTop = host.totalPaddingTop.toFloat()
        val contentRight = (host.width - host.totalPaddingRight).toFloat()
        if (contentRight <= contentLeft) return

        // The pill wraps the text's lines, and only the text's lines. Every row is laid out the way stock Discord
        // lays a message out - left, with the text running its own direction - so the line box and the glyphs agree:
        // the paragraph is ALIGN_NORMAL, which puts an Arabic line at the right edge of its own box and a Latin line at
        // the left, exactly where they are drawn. The trailing space that wraps a line is the only part of the box the
        // glyphs do not reach, and it is left in: trimming it is what put the pill inside the ink on mixed lines.
        val box = BubbleGeometry.box(
            lineCount = layout.lineCount,
            line = { index ->
                bounds[0] = (layout.getLineLeft(index) + contentLeft).coerceIn(contentLeft, contentRight)
                bounds[1] = (layout.getLineRight(index) + contentLeft).coerceIn(contentLeft, contentRight)
                bounds[2] = layout.getLineTop(index) + contentTop
                bounds[3] = layout.getLineBottom(index) + contentTop
                bounds
            },
            insetX = insetX,
            insetY = insetY,
            width = host.width.toFloat(),
            height = host.height.toFloat(),
        )
        if (box == null) {
            skipGeometry++
            return
        }
        rect.set(box.left, box.top, box.right, box.bottom)

        val expectedWidth = layout.width + host.totalPaddingLeft + host.totalPaddingRight
        if (kotlin.math.abs(host.width - expectedWidth) > 1) widthMiss++

        if (layout.lineCount > boxLines) {
            boxLines = layout.lineCount
            boxSample = "lines=" + layout.lineCount +
                " view=" + host.width + "x" + host.height +
                " layout=" + layout.width + "x" + layout.height +
                " pad=" + host.totalPaddingLeft + "/" + host.totalPaddingRight +
                " radius=" + (radiusDp * density).toInt() +
                " pill=" + rect.left.toInt() + ".." + rect.right.toInt()
        }

        // Recorded in the row's coordinates, from the same on-screen positions the paint itself uses, and never
        // adjusted afterwards. The bubble is the text's own box, so the only way it can be outside the row is if the
        // text is too - and that is fixed by moving the whole view, not by moving the bubble away from its text.
        drawRecorded++
        val row = rowOf?.invoke()
        var hostLeftInRow = 0f
        if (row != null) {
            runCatching {
                host.getLocationOnScreen(hostPos)
                row.getLocationOnScreen(rowPos)
                hostLeftInRow = (hostPos[0] - rowPos[0]).toFloat()
            }
        }
        val drawnLeft = hostLeftInRow + rect.left
        val drawnRight = hostLeftInRow + rect.right
        val rowWidthPx = rowWidthOf?.invoke() ?: 0
        if (rowWidthPx > 0 && (drawnRight > rowWidthPx - edgeMarginPx + 1.5f || drawnLeft < edgeMarginPx - 1.5f)) {
            overflowHits++
            if (overflowSample.isEmpty()) {
                overflowSample = "rowW=" + rowWidthPx + " hostX=" + hostLeftInRow.toInt() +
                    " left=" + drawnLeft.toInt() + " right=" + drawnRight.toInt()
            }
        }
        if (drawnRight > maxRightSeen) {
            maxRightSeen = drawnRight
            edgeSample = "rowW=" + rowWidthPx + " hostX=" + hostLeftInRow.toInt() +
                " left=" + drawnLeft.toInt() + " right=" + drawnRight.toInt()
        }
        if (drawnLeft < minLeftSeen) minLeftSeen = drawnLeft

        // A picture that is set but not downloaded yet must never fall back to the colour. The colour under a fading
        // picture is exactly what made a transparency change turn the bubble blue. While the picture is on its way the
        // row is left as the client drew it, and the bubble appears when the bitmap is in hand.
        if (image == null && imageLoading) return

        val radius = radiusDp * density
        paint.style = Paint.Style.FILL
        // A drawn picture is the whole fill. The colour is set to transparent, not merely left for the shader to
        // override, so nothing can ever be painted under a fading picture - that underlay is what turned the bubble
        // blue when he lowered the transparency.
        paint.color = if (image != null) 0 else color
        // A BitmapShader ignores the colour's alpha, so a picture fill takes its transparency from the paint's own
        // alpha. The colour and gradient paths carry the same fillOpacity baked into their own colours, so the one
        // number from the style drives both.
        paint.alpha = if (image != null) fillAlpha else 255
        if (image != null) {
            // Cover the pill with the picture, clipped to the same rounded shape.
            val scale = maxOf(rect.width() / image.width, rect.height() / image.height)
            val matrix = Matrix().apply {
                setScale(scale, scale)
                postTranslate(
                    rect.centerX() - image.width * scale / 2f,
                    rect.centerY() - image.height * scale / 2f,
                )
            }
            paint.shader = BitmapShader(image, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                setLocalMatrix(matrix)
            }
        }
        paint.shader = if (image != null) paint.shader else gradientColors?.takeIf { it.size >= 2 }?.let { stops ->
            // One axis through the centre, long enough to reach the farthest corner at this angle, so the gradient runs
            // edge to edge with nothing clamped flat at either end.
            val radians = Math.toRadians(gradientAngle.toDouble())
            val cos = Math.cos(radians).toFloat()
            val sin = Math.sin(radians).toFloat()
            val half = BubbleGeometry.gradientHalfAxis(gradientAngle, rect.width(), rect.height())
            val dx = cos * half
            val dy = sin * half
            val positions = FloatArray(stops.size) { it / (stops.size - 1f) }
            LinearGradient(
                rect.centerX() - dx,
                rect.centerY() - dy,
                rect.centerX() + dx,
                rect.centerY() + dy,
                stops,
                positions,
                Shader.TileMode.CLAMP,
            )
        }
        canvas.drawRoundRect(rect, radius, radius, paint)
        paint.shader = null
        paint.alpha = 255

        if (!captured && patternId.isNotEmpty()) {
            captured = true
            drawSample = "pattern=" + patternId +
                " rect=" + rect.width().toInt() + "x" + rect.height().toInt() +
                " image=" + (image != null) +
                " angle=" + gradientAngle +
                " stops=" + (gradientColors?.size ?: 0) +
                " text=" + host.textSize.toInt()
        }

        // The drawn style sits over the fill and under the text, clipped to the same rounded shape. It is skipped
        // entirely when a picture was drawn: a pattern over a picture is what hid the picture in the first place, and
        // a picture that was set on a styled row must win over the style, not sit under it.
        if (image == null) {
            if (flagCode.isNotEmpty() && Flags.bitmap(flagCode) != null) {
                drawFlag(canvas, rect, radius, flagCode)
            } else if (patternId in BubblePattern.countries) {
                drawBands(canvas, rect, radius, density)
            } else {
                BubblePattern.draw(canvas, rect, radius, patternId, patternColor, density, host.textSize)
            }
        }

        if (strokeWidthDp > 0f) {
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = (strokeWidthDp * density).coerceAtLeast(1f)
            paint.color = strokeColor
            canvas.drawRoundRect(rect, radius, radius, paint)
        }
    }

    /** Country styles: the remaining gradient stops as equal bands along the bottom edge, inside the rounded clip. */
    /**
     * A country's flag filling the bubble.
     *
     * The flag is scaled to the bubble's height with its aspect ratio kept and centred horizontally. The space left and
     * right of it is filled by stretching the flag's own outermost column outwards, so the bands run the full width
     * while the emblem in the middle stays round - the same result the three-band drawing gave for one flag, now for
     * all of them. Nothing is cropped and nothing is stretched horizontally. Everything is clipped to the bubble's
     * rounded shape.
     */
    private fun drawFlag(canvas: Canvas, rect: RectF, radius: Float, code: String) {
        val flag = Flags.bitmap(code) ?: return
        if (flag.width <= 0 || flag.height <= 0) return

        val clip = Path().apply { addRoundRect(rect, radius, radius, Path.Direction.CW) }
        canvas.save()
        canvas.clipPath(clip)

        val scale = rect.height() / flag.height
        val drawnWidth = flag.width * scale
        val left = rect.centerX() - drawnWidth / 2f
        val right = left + drawnWidth

        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { isFilterBitmap = true }
        val oneColumn = Rect(0, 0, 1, flag.height)

        // The flag's own left column, stretched from the bubble's left edge to where the flag starts.
        if (left > rect.left) {
            canvas.drawBitmap(flag, oneColumn, RectF(rect.left, rect.top, left + 0.5f, rect.bottom), paint)
        }
        // The flag itself, full height, centred.
        canvas.drawBitmap(flag, null, RectF(left, rect.top, right, rect.bottom), paint)
        // Its right column, stretched from where the flag ends to the bubble's right edge.
        if (right < rect.right) {
            val lastColumn = Rect(flag.width - 1, 0, flag.width, flag.height)
            canvas.drawBitmap(flag, lastColumn, RectF(right - 0.5f, rect.top, rect.right, rect.bottom), paint)
        }
        canvas.restore()
    }

    private fun drawBands(canvas: Canvas, rect: RectF, radius: Float, density: Float) {
        val stops = gradientColors ?: return
        if (stops.size < 2) return

        val bandHeight = minOf(BubblePattern.BAND_DP * density, rect.height() / 3f)
        val colours = stops.copyOfRange(1, stops.size)
        val sliceHeight = bandHeight / colours.size

        val clip = Path().apply { addRoundRect(rect, radius, radius, Path.Direction.CW) }
        canvas.save()
        canvas.clipPath(clip)
        val paint = Paint()
        for ((index, colour) in colours.withIndex()) {
            paint.color = colour
            val top = rect.bottom - bandHeight + index * sliceHeight
            canvas.drawRect(rect.left, top, rect.right, top + sliceHeight, paint)
        }
        canvas.restore()
    }

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        paint.colorFilter = colorFilter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
