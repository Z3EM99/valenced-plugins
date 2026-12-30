package com.z3em99.testmessagebubbles

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF

/**
 * The drawn bubble styles: plain geometry over the fill, clipped to the pill and kept light so the text stays readable.
 *
 * Every shape is deterministic (a small seeded generator), so a pill looks the same every time it is drawn and while
 * it scrolls. Density and weight follow the reference previews: dots of a few dp, strokes of about 1.5 dp, alpha well
 * under full so nothing in the middle of the pill fights the text.
 */

internal object BubblePattern {
    val ids = setOf(
        "panda", "fox", "bunny", "kitty", "penguin", "bee", "snow-day", "blossom",
        "autumn", "summer", "cloudy", "moonlight", "starry", "party", "sakura", "citrus",
        "hedgehog", "whale", "sunflower", "kite", "cactus",
        "ramadan", "eid", "winter", "christmas", "newyear", "halloween", "spring", "summersun",
        "autumnleaves", "firstsnow",
    )

    /** Country styles: the fill is the first stop and the rest are bands along the bottom edge. */
    val countries = setOf(
        "egypt", "saudi", "algeria", "morocco", "tunisia", "jordan", "qatar", "japan",
        "england", "spain", "argentina", "brazil", "france", "germany", "italy", "turkiye",
    )

    fun isKnown(id: String) = id in ids || id in countries

    /** The band along the bottom edge of a country style, in dp. */
    const val BAND_DP = 7f

    fun draw(
        canvas: Canvas,
        rect: RectF,
        radius: Float,
        id: String,
        color: Int,
        density: Float,
        textSizePx: Float = 0f,
    ) {
        if (id.isEmpty() || id !in ids) return

        val clip = Path().apply { addRoundRect(rect, radius, radius, Path.Direction.CW) }
        canvas.save()
        canvas.clipPath(clip)

        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.FILL
            // Light enough that the words stay on top of it, whatever colour the style gives the pattern.
            alpha = 110
        }
        val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.STROKE
            strokeWidth = 1.6f * density
            strokeCap = Paint.Cap.ROUND
            alpha = 110
        }

        // The seasonal family reuses the drawings it names; only the ids are new.
        val shape = when (id) {
            "ramadan", "halloween", "summersun" -> "starry"
            "eid", "newyear" -> "party"
            "winter", "firstsnow" -> "snowflake"
            "christmas" -> "snowflake-light"
            "spring", "autumnleaves" -> "autumn"
            else -> id
        }

        val random = Lcg(shape.hashCode())
        // Scale to the text, not to the bubble: a shape a little under two text lines tall reads as a pattern, while a
        // shape sized from the pill's height on a multi-line message comes out bigger than the words it sits behind.
        val unit = minOf(
            rect.height(),
            if (textSizePx > 0f) textSizePx * 1.6f else 16f * density,
            24f * density,
        )
        val width = rect.width()
        val height = rect.height()

        fun x(): Float = rect.left + random.next() * width
        fun y(): Float = rect.top + random.next() * height

        when (shape) {
            "panda" -> repeat(7) {
                canvas.drawCircle(x(), y(), unit * (0.04f + random.next() * 0.07f), paint)
            }

            "fox" -> repeat(6) {
                val edge = if (it % 2 == 0) rect.left + unit * 0.15f else rect.right - unit * 0.15f
                val top = rect.top + (it / 2f + 0.15f) * height / 3f
                val length = unit * 0.22f
                val direction = if (it % 2 == 0) 1f else -1f
                canvas.drawLine(edge, top, edge + length * direction, top + length * 0.8f, stroke)
            }

            "bunny" -> repeat(6) {
                val centreX = rect.left + (it + 0.5f) * width / 6f
                canvas.drawCircle(centreX, rect.bottom - unit * (0.08f + random.next() * 0.1f), unit * 0.05f, paint)
            }

            "kitty" -> {
                val columns = 5
                val rows = 2
                for (column in 0 until columns) for (row in 0 until rows) {
                    if (random.next() < 0.35f) continue
                    val centreX = rect.left + (column + 0.5f) * width / columns
                    val centreY = rect.top + (row + 0.5f) * height / rows
                    canvas.drawCircle(centreX, centreY, unit * 0.035f, paint)
                }
            }

            "penguin" -> {
                val spots = listOf(0.12f to 0.25f, 0.85f to 0.3f, 0.2f to 0.8f, 0.8f to 0.75f)
                for ((fx, fy) in spots) {
                    canvas.drawCircle(rect.left + fx * width, rect.top + fy * height, unit * 0.11f, paint)
                }
            }

            "bee" -> {
                var top = rect.top + height * 0.18f
                while (top < rect.bottom) {
                    canvas.drawRect(rect.left, top, rect.right, top + 1.8f * density, paint)
                    top += 7f * density
                }
            }

            "snow-day" -> {
                paint.alpha = 100
                repeat(14) { canvas.drawCircle(x(), y(), unit * 0.025f, paint) }
            }

            "blossom" -> repeat(3) {
                val centreX = rect.left + (it + 0.5f) * width / 3f
                val centreY = rect.top + height * (0.3f + random.next() * 0.4f)
                val petal = unit * 0.055f
                for (petalIndex in 0 until 5) {
                    val angle = Math.toRadians((petalIndex * 72).toDouble())
                    canvas.drawCircle(
                        centreX + (Math.cos(angle) * petal * 1.4).toFloat(),
                        centreY + (Math.sin(angle) * petal * 1.4).toFloat(),
                        petal,
                        paint,
                    )
                }
            }

            "autumn" -> repeat(5) {
                canvas.save()
                val centreX = x()
                val centreY = y()
                canvas.rotate(random.next() * 180f, centreX, centreY)
                val leaf = RectF(centreX - unit * 0.08f, centreY - unit * 0.035f, centreX + unit * 0.08f, centreY + unit * 0.035f)
                canvas.drawOval(leaf, paint)
                canvas.restore()
            }

            "summer" -> {
                var top = rect.top + height * 0.25f
                while (top < rect.bottom) {
                    val path = Path()
                    path.moveTo(rect.left, top)
                    var step = 0
                    while (step <= 24) {
                        val fraction = step / 24f
                        path.lineTo(
                            rect.left + fraction * width,
                            top + (Math.sin(fraction * Math.PI * 3).toFloat() * unit * 0.06f),
                        )
                        step++
                    }
                    canvas.drawPath(path, stroke)
                    top += height * 0.28f
                }
            }

            "cloudy" -> repeat(2) {
                val oval = RectF()
                val centreX = rect.left + (0.3f + it * 0.4f) * width
                val centreY = rect.top + (0.35f + it * 0.3f) * height
                oval.set(centreX - unit * 0.35f, centreY - unit * 0.18f, centreX + unit * 0.35f, centreY + unit * 0.18f)
                paint.alpha = 110
                canvas.drawOval(oval, paint)
            }

            "moonlight" -> repeat(3) {
                val centreX = x()
                val centreY = y()
                val outer = unit * 0.11f
                val crescent = Path().apply {
                    addCircle(centreX, centreY, outer, Path.Direction.CW)
                    addCircle(centreX + outer * 0.55f, centreY - outer * 0.35f, outer * 0.9f, Path.Direction.CW)
                }
                crescent.fillType = Path.FillType.EVEN_ODD
                canvas.drawPath(crescent, paint)
            }

            "starry" -> repeat(6) {
                val centreX = x()
                val centreY = y()
                val arm = unit * 0.07f
                val path = Path().apply {
                    moveTo(centreX, centreY - arm)
                    lineTo(centreX + arm * 0.28f, centreY - arm * 0.28f)
                    lineTo(centreX + arm, centreY)
                    lineTo(centreX + arm * 0.28f, centreY + arm * 0.28f)
                    lineTo(centreX, centreY + arm)
                    lineTo(centreX - arm * 0.28f, centreY + arm * 0.28f)
                    lineTo(centreX - arm, centreY)
                    lineTo(centreX - arm * 0.28f, centreY - arm * 0.28f)
                    close()
                }
                canvas.drawPath(path, paint)
            }

            "party" -> repeat(8) {
                canvas.save()
                val centreX = x()
                val centreY = y()
                canvas.rotate(random.next() * 90f - 45f, centreX, centreY)
                val halfWidth = unit * 0.05f
                val halfHeight = unit * 0.025f
                canvas.drawRect(centreX - halfWidth, centreY - halfHeight, centreX + halfWidth, centreY + halfHeight, paint)
                canvas.restore()
            }

            "sakura" -> repeat(7) {
                val centreX = rect.left + (it + 0.5f) * width / 7f
                val centreY = rect.bottom - unit * 0.1f
                val petal = unit * 0.05f
                for (petalIndex in 0 until 5) {
                    val angle = Math.toRadians((petalIndex * 72 + 20).toDouble())
                    canvas.drawCircle(
                        centreX + (Math.cos(angle) * petal * 1.3).toFloat(),
                        centreY + (Math.sin(angle) * petal * 1.3).toFloat(),
                        petal,
                        paint,
                    )
                }
            }

            "hedgehog" -> repeat(16) {
                canvas.drawCircle(x(), y(), unit * (0.02f + random.next() * 0.03f), paint)
            }

            "whale" -> repeat(3) {
                val oval = RectF()
                val centreX = rect.left + (0.2f + it * 0.3f) * width
                val centreY = rect.top + (0.3f + random.next() * 0.4f) * height
                oval.set(centreX - unit * 0.3f, centreY - unit * 0.14f, centreX + unit * 0.3f, centreY + unit * 0.14f)
                canvas.drawOval(oval, paint)
            }

            "sunflower" -> repeat(3) {
                val centreX = rect.left + (it + 0.5f) * width / 3f
                val centreY = rect.top + height * (0.35f + random.next() * 0.3f)
                val petal = unit * 0.06f
                for (petalIndex in 0 until 5) {
                    val angle = Math.toRadians((petalIndex * 72).toDouble())
                    canvas.drawCircle(
                        centreX + (Math.cos(angle) * petal * 1.4).toFloat(),
                        centreY + (Math.sin(angle) * petal * 1.4).toFloat(),
                        petal,
                        paint,
                    )
                }
            }

            "kite" -> repeat(5) {
                canvas.save()
                val centreX = x()
                val centreY = y()
                canvas.rotate(25f, centreX, centreY)
                val arm = unit * 0.08f
                val path = Path().apply {
                    moveTo(centreX, centreY - arm)
                    lineTo(centreX + arm * 0.3f, centreY - arm * 0.3f)
                    lineTo(centreX + arm, centreY)
                    lineTo(centreX + arm * 0.3f, centreY + arm * 0.3f)
                    lineTo(centreX, centreY + arm)
                    lineTo(centreX - arm * 0.3f, centreY + arm * 0.3f)
                    lineTo(centreX - arm, centreY)
                    lineTo(centreX - arm * 0.3f, centreY - arm * 0.3f)
                    close()
                }
                canvas.drawPath(path, paint)
                canvas.restore()
            }

            "cactus" -> {
                stroke.strokeWidth = 2.4f * density
                var column = rect.left + width * 0.15f
                while (column < rect.right) {
                    var top = rect.top + height * 0.25f
                    while (top < rect.bottom - height * 0.2f) {
                        canvas.drawLine(column, top, column, top + unit * 0.18f, stroke)
                        top += unit * 0.4f
                    }
                    column += width * 0.2f
                }
            }

            "snowflake", "snowflake-light" -> {
                if (shape == "snowflake-light") paint.alpha = 105
                repeat(6) {
                    canvas.save()
                    val centreX = x()
                    val centreY = y()
                    canvas.rotate(45f + random.next() * 40f, centreX, centreY)
                    val half = unit * 0.045f
                    canvas.drawRect(centreX - half, centreY - half, centreX + half, centreY + half, paint)
                    canvas.restore()
                }
            }

            "citrus" -> {
                val inset = unit * 0.22f
                stroke.alpha = 130
                canvas.drawCircle(rect.right - inset, rect.top + inset, unit * 0.2f, stroke)
            }
        }

        canvas.restore()
    }

    /** Tiny deterministic generator, so the same pill always looks the same. */
    private class Lcg(seed: Int) {
        private var state = if (seed == 0) 1 else seed

        fun next(): Float {
            state = state * 1664525 + 1013904223
            return ((state ushr 8) and 0xFFFF) / 65535f
        }
    }
}
