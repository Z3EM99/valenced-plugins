package com.z3em99.testmessagebubbles

/**
 * The custom text colour's scope, checked on a plain JVM.
 *
 * The custom colour is a shader over the message paint, so wherever it lands it covers the colour the
 * row already carried - including the role colour another plugin set for that author. These checks
 * pin the two things the fix turns on: with the default scope only the reader's own messages are
 * painted, and "everyone" paints every message.
 */
private var failures = 0

private fun check(name: String, ok: Boolean) {
    if (ok) {
        println("ok   $name")
    } else {
        failures += 1
        println("FAIL $name")
    }
}

fun main() {
    // The default, and anything unreadable, is the safe scope.
    check("no value is mine", TextScope.parse(null) == TextScope.MINE)
    check("an empty value is mine", TextScope.parse("") == TextScope.MINE)
    check("a value with spaces is mine", TextScope.parse("   ") == TextScope.MINE)
    check("a typo is mine", TextScope.parse("everyone!") == TextScope.MINE)
    check("everyone reads as everyone", TextScope.parse("everyone") == TextScope.EVERYONE)
    check("Everyone with spaces and caps still reads as everyone", TextScope.parse(" Everyone ") == TextScope.EVERYONE)

    // Which messages may be painted.
    check("mine: my own message is painted", TextScope.paints(TextScope.MINE, mine = true))
    check("mine: another author is left alone", !TextScope.paints(TextScope.MINE, mine = false))
    check("mine: an unreadable scope still leaves another author alone", !TextScope.paints(null, mine = false))
    check("everyone: my own message is painted", TextScope.paints(TextScope.EVERYONE, mine = true))
    check("everyone: another author is painted", TextScope.paints(TextScope.EVERYONE, mine = false))

    // What a row ends up showing, given a role colour it already carries.
    val roleColour = 0xFF5865F2.toInt()
    val customColour = 0xFFFF0000.toInt()
    fun textOf(scope: String, mine: Boolean): Int = if (TextScope.paints(scope, mine)) customColour else roleColour

    check("default: another author keeps the role colour", textOf(TextScope.MINE, false) == roleColour)
    check("default: my own line gets the custom colour", textOf(TextScope.MINE, true) == customColour)
    check(
        "everyone: both lines get the custom colour",
        textOf(TextScope.EVERYONE, false) == customColour && textOf(TextScope.EVERYONE, true) == customColour,
    )

    // The settings page names the two choices.
    check("the default label is My messages only", TextScope.label(null) == "My messages only")
    check("the everyone label is Everyone", TextScope.label("everyone") == "Everyone")

    if (failures > 0) {
        println("$failures check(s) failed")
        kotlin.system.exitProcess(1)
    }
    println("all scope checks passed")
}
