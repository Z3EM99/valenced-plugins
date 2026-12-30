@file:JvmName("TestMessageBubbles")

package com.z3em99.testmessagebubbles

import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerNativeMethod

@Suppress("UNUSED")
val testMessageBubblesPlugin = plugin {
    var hooks: BubbleHooks? = null

    start {
        val bubbleHooks = BubbleHooks(dexFinder, log)
        hooks = bubbleHooks

        // JS half: callNativeMethodSync("com.z3em99.test-message-bubbles.setStyle", [json])
        registerNativeMethod("$PLUGIN_ID.setStyle") { args ->
            bubbleHooks.setStyle(args.firstOrNull() as? String)
            null
        }

        registerNativeMethod("$PLUGIN_ID.clear") {
            bubbleHooks.clear()
            null
        }

        // Read-only: which "mine" detection was found, for the JS half to print once at start.
        registerNativeMethod("$PLUGIN_ID.mineMode") { bubbleHooks.mineMode() }

        // Read-only: one line of counters for the JS half to print into the log he can copy.
        registerNativeMethod("$PLUGIN_ID.status") { bubbleHooks.status() }

        // The JS row hook reports message ids here: callNativeMethodSync("com.z3em99.test-message-bubbles.noteRows", [json])
        registerNativeMethod("$PLUGIN_ID.noteRows") { args ->
            bubbleHooks.noteRows(args.firstOrNull() as? String)
            null
        }

        // The activity is what the light sweep walks: a screen that was already laid out when the plugin started has
        // rows that will never fire a measure or a bind, and they have to be dressed too.
        withAppActivity { activity -> bubbleHooks.attachActivity(activity) }

        log.i { "Message Bubbles native half started" }
    }

    stop {
        hooks?.dispose()
        hooks = null
    }
}
