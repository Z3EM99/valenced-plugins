import com.z3em99.messagebubbles.BubbleGeometry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Proves the bubble rectangle for the row shapes that broke on his phone.
 *
 * Lines are given the way BubbleDrawable builds them: left/right are the layout's line extents clamped to the text
 * view's content box, top/bottom are the line's vertical extent, all in the text view's coordinates.
 */
class GeometryTest {
    // The reference look: 8 dp horizontal, 5 dp vertical.
    private val insetX = 8f
    private val insetY = 5f

    private fun lines(vararg boxes: FloatArray) = boxes.toList()

    private fun box(lines: List<FloatArray>, width: Float, height: Float) =
        BubbleGeometry.box(lines.size, { lines[it] }, insetX, insetY, width, height)

    @Test
    fun `long single line is covered and clamped inside the view`() {
        val text = lines(floatArrayOf(0f, 360f, 4f, 44f))
        val bubble = assertNotNull(box(text, 360f, 48f))

        assertEquals(0f, bubble.left)
        assertEquals(360f, bubble.right)
        assertEquals(0f, bubble.top)
        assertEquals(48f, bubble.bottom)
    }

    @Test
    fun `short line hugs the text instead of filling the row`() {
        val text = lines(floatArrayOf(0f, 90f, 0f, 40f))
        val bubble = assertNotNull(box(text, 400f, 48f))

        assertEquals(0f, bubble.left)
        assertEquals(98f, bubble.right)
        assertEquals(45f, bubble.bottom)
        assertTrue(bubble.right < 200f, "short text must not stretch to the row width")
    }

    @Test
    fun `multi line block gets one box around the widest line`() {
        val text = lines(
            floatArrayOf(0f, 300f, 0f, 40f),
            floatArrayOf(0f, 180f, 40f, 80f),
            floatArrayOf(0f, 240f, 80f, 120f),
        )
        val bubble = assertNotNull(box(text, 400f, 140f))

        assertEquals(0f, bubble.left)
        assertEquals(308f, bubble.right)
        assertEquals(0f, bubble.top)
        assertEquals(125f, bubble.bottom)
    }

    @Test
    fun `reply row - only the body lines are used`() {
        val body = lines(floatArrayOf(0f, 210f, 60f, 100f))
        val bubble = assertNotNull(box(body, 400f, 140f))

        assertEquals(55f, bubble.top)
        assertEquals(105f, bubble.bottom)
        assertEquals(218f, bubble.right)
    }

    @Test
    fun `OP row - text ending at the view edge is clamped, not overflowing`() {
        val text = lines(floatArrayOf(0f, 400f, 0f, 40f))
        val bubble = assertNotNull(box(text, 400f, 48f))

        assertEquals(400f, bubble.right)
        assertEquals(0f, bubble.left)
    }

    @Test
    fun `right aligned own message hugs the right edge`() {
        val text = lines(floatArrayOf(150f, 400f, 0f, 40f))
        val bubble = assertNotNull(box(text, 400f, 48f))

        assertEquals(142f, bubble.left)
        assertEquals(400f, bubble.right)
    }

    @Test
    fun `a large radius eats into the first character unless the padding clears it`() {
        // 16 dp radius at 3x density = 48 px; text starts 15 px down and is 72 px tall.
        val reach = BubbleGeometry.cornerInset(radiusPx = 48f, textTop = 15f, textHeight = 72f, slack = 3f)
        assertTrue(reach > 3f, "the corner must demand more than the 8 dp of padding at this radius")
        assertTrue(reach < 20f)
    }

    @Test
    fun `a small radius needs nothing extra`() {
        assertEquals(0f, BubbleGeometry.cornerInset(radiusPx = 8f, textTop = 15f, textHeight = 72f, slack = 3f))
    }

    /**
     * The seam: with the old axis, a 140 x 40 bubble at 45 degrees had its gradient end at 119.5 px, leaving the last
     * 20.5 px clamped to one flat colour. These tests prove the axis reaches every corner at every angle.
     */
    @Test
    fun `the gradient axis reaches every corner at any angle`() {
        val width = 140f
        val height = 40f
        for (angle in listOf(0f, 30f, 45f, 60f, 90f, 135f, 180f, 225f, 270f, 315f)) {
            val radians = Math.toRadians(angle.toDouble())
            val cos = kotlin.math.cos(radians).toFloat()
            val sin = kotlin.math.sin(radians).toFloat()
            val half = BubbleGeometry.gradientHalfAxis(angle, width, height)
            for (cornerX in listOf(-width / 2f, width / 2f)) {
                for (cornerY in listOf(-height / 2f, height / 2f)) {
                    // How far the corner sits along the gradient axis, from the centre.
                    val along = cornerX * cos + cornerY * sin
                    assertTrue(
                        kotlin.math.abs(along) <= half + 0.01f,
                        "angle $angle: corner ($cornerX, $cornerY) sits at $along, axis is $half",
                    )
                }
            }
        }
    }

    @Test
    fun `the old axis formula is what left the flat tail`() {
        // The old code used cos * width / 2 and sin * height / 2 as the components.
        val angle = 45.0
        val radians = Math.toRadians(angle)
        val oldEndX = kotlin.math.cos(radians).toFloat() * (140f / 2f)
        val oldFlat = 140f / 2f - oldEndX
        assertTrue(oldFlat > 15f, "the old axis ended $oldFlat px before the right edge")
        val newHalf = BubbleGeometry.gradientHalfAxis(45f, 140f, 40f)
        assertTrue(newHalf > oldEndX, "the new axis must be longer than the old one")
    }

    @Test
    fun `nothing to draw when there are no lines`() {
        assertNull(box(emptyList(), 400f, 48f))
    }

    @Test
    fun `an empty line alone draws nothing`() {
        val text = lines(floatArrayOf(10f, 10f, 0f, 40f))
        assertNull(box(text, 400f, 48f))
    }
}
