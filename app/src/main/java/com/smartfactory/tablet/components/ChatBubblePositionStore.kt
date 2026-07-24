package com.smartfactory.tablet.components

import android.content.Context
import androidx.compose.ui.geometry.Offset


/** Persist / snap helpers for draggable chat FAB (Messenger-style). */
object ChatBubblePositionStore {
    private const val PREFS = "chat_bubble"
    private const val KEY_X = "fab_x"
    private const val KEY_Y = "fab_y"
    private const val KEY_SIDE = "fab_side"

    fun load(
        context: Context,
        containerW: Float,
        containerH: Float,
        fabPx: Float,
        marginPx: Float,
    ): Offset {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val side = prefs.getString(KEY_SIDE, "right") ?: "right"
        val savedY = prefs.getFloat(KEY_Y, Float.NaN)
        val y = if (savedY.isNaN()) {
            (containerH - marginPx - fabPx).coerceAtLeast(marginPx)
        } else {
            savedY.coerceIn(marginPx, (containerH - marginPx - fabPx).coerceAtLeast(marginPx))
        }
        val x = if (side == "left") {
            marginPx
        } else {
            (containerW - marginPx - fabPx).coerceAtLeast(marginPx)
        }
        return Offset(x, y)
    }

    fun save(context: Context, pos: Offset, containerW: Float, fabPx: Float) {
        val side = if (pos.x + fabPx / 2f < containerW / 2f) "left" else "right"
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SIDE, side)
            .putFloat(KEY_X, pos.x)
            .putFloat(KEY_Y, pos.y)
            .apply()
    }

    fun clamp(
        pos: Offset,
        containerW: Float,
        containerH: Float,
        fabPx: Float,
        marginPx: Float,
    ): Offset {
        val maxX = (containerW - marginPx - fabPx).coerceAtLeast(marginPx)
        val maxY = (containerH - marginPx - fabPx).coerceAtLeast(marginPx)
        // Keep above QR FAB zone (~100dp from bottom-end) only when near bottom-right —
        // user can still drag there; soft clamp maxY already handles edges.
        return Offset(
            pos.x.coerceIn(marginPx, maxX),
            pos.y.coerceIn(marginPx, maxY),
        )
    }

    fun snap(
        pos: Offset,
        containerW: Float,
        containerH: Float,
        fabPx: Float,
        marginPx: Float,
    ): Offset {
        val clamped = clamp(pos, containerW, containerH, fabPx, marginPx)
        val x = if (clamped.x + fabPx / 2f < containerW / 2f) {
            marginPx
        } else {
            (containerW - marginPx - fabPx).coerceAtLeast(marginPx)
        }
        return Offset(x, clamped.y)
    }

    fun isLeftSide(pos: Offset, containerW: Float, fabPx: Float): Boolean =
        pos.x + fabPx / 2f < containerW / 2f
}
