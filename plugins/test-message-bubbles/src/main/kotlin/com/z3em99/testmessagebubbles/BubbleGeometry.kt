package com.z3em99.testmessagebubbles

/** A rectangle in a text view's coordinate space. */
internal class BubbleBox(val left: Float, val top: Float, val right: Float, val bottom: Float)

/**
 * The bubble around a block of text lines.
 *
 * Pure geometry with no Android types, so the harness can prove it on the JVM: give it the line boxes a
 * [android.text.Layout] reports (left, right, top, bottom per line, already in the text view's coordinates), the
 * padding to add around them, and the view's size. It returns the box to draw, or null when there is nothing to draw.
 *
 * Rules:
 * - the box covers the union of every line, so multi-line text gets one block;
 * - every side gets its padding ([insetX] horizontally, [insetY] vertically), including the first line's top
 *   and the last line's bottom;
 * - the box never leaves the view, because a background is clipped to it, so text can never be cut by the bubble.
 */
internal object BubbleGeometry {
    fun box(
        lineCount: Int,
        line: (index: Int) -> FloatArray,
        insetX: Float,
        insetY: Float,
        width: Float,
        height: Float,
    ): BubbleBox? {
        if (lineCount <= 0) return null

        var left = Float.MAX_VALUE
        var right = -Float.MAX_VALUE
        var top = Float.MAX_VALUE
        var bottom = -Float.MAX_VALUE

        for (index in 0 until lineCount) {
            val bounds = line(index)
            // The block's height comes from every line, including an empty one: a blank first or last line is part of
            // the text the bubble wraps. Its width comes only from lines that actually have glyphs, so a blank line
            // never stretches the bubble sideways.
            top = minOf(top, bounds[2])
            bottom = maxOf(bottom, bounds[3])

            val lineLeft = bounds[0]
            val lineRight = bounds[1]
            if (lineRight <= lineLeft) continue

            left = minOf(left, lineLeft)
            right = maxOf(right, lineRight)
        }

        if (left > right || top > bottom) return null

        var boxLeft = left - insetX
        var boxTop = top - insetY
        var boxRight = right + insetX
        var boxBottom = bottom + insetY

        if (boxLeft < 0f) boxLeft = 0f
        if (boxTop < 0f) boxTop = 0f
        if (boxRight > width) boxRight = width
        if (boxBottom > height) boxBottom = height

        if (boxLeft >= boxRight || boxTop >= boxBottom) return null
        return BubbleBox(boxLeft, boxTop, boxRight, boxBottom)
    }

    /**
     * How far a rounded corner reaches in horizontally at the text's top edge.
     *
     * The corner is a quarter circle of [radiusPx] centred `radiusPx` in from the edge. At a vertical distance
     * [textTop] from the top the curve sits `r - sqrt(r^2 - (r - textTop)^2)` in from the edge. Text laid out closer
     * than that to the edge has its first and last characters eaten by the curve, which is what "the text is cut"
     * looks like. Returns 0 when the text clears the corner entirely.
     */
    /**
     * Half the length of a gradient axis that covers a [width] x [height] box at [angleDegrees].
     *
     * A rotated linear gradient is one line through the box centre. Its half-length has to reach the farthest corner
     * projected onto that line, which is `(|cos| * width + |sin| * height) / 2`. Using `cos * width / 2` and
     * `sin * height / 2` as the two components - the obvious reading - gives an axis that is shorter than that for every
     * angle except 0 and 90, so the gradient ends inside the box and the rest is clamped flat: a hard stop and a
     * flatter tail before the far edge. That is the seam on his bubbles.
     */
    fun gradientHalfAxis(angleDegrees: Float, width: Float, height: Float): Float {
        val radians = Math.toRadians(angleDegrees.toDouble())
        val cos = kotlin.math.abs(kotlin.math.cos(radians)).toFloat()
        val sin = kotlin.math.abs(kotlin.math.sin(radians)).toFloat()
        return (cos * width + sin * height) / 2f
    }

    fun cornerInset(radiusPx: Float, textTop: Float, textHeight: Float, slack: Float): Float {
        if (radiusPx <= 0f) return 0f
        // The tightest point for the text is its top edge, or the centre of the corner arc when the text is taller.
        val distance = minOf(textTop, textHeight / 2f).coerceAtLeast(0f)
        if (distance >= radiusPx) return 0f
        val reach = radiusPx - kotlin.math.sqrt(radiusPx * radiusPx - (radiusPx - distance) * (radiusPx - distance))
        return (reach + slack).coerceAtLeast(0f)
    }
}
