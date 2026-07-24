package com.smartfactory.tablet.components

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

/**
 * Lucide `message-circle` — khớp icon FAB chat trên Web (`ChatBubbleDock.tsx`).
 *
 * SVG path: `M7.9 20A9 9 0 1 0 4 16.1L2 22Z`
 */
val MessageCircleIcon: ImageVector
    get() {
        if (_messageCircle != null) return _messageCircle!!
        _messageCircle = ImageVector.Builder(
            name = "MessageCircle",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                fill = null,
                stroke = SolidColor(Color.Black),
                strokeLineWidth = 2f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(7.9f, 20f)
                arcTo(
                    horizontalEllipseRadius = 9f,
                    verticalEllipseRadius = 9f,
                    theta = 0f,
                    isMoreThanHalf = true,
                    isPositiveArc = false,
                    x1 = 4f,
                    y1 = 16.1f,
                )
                lineTo(2f, 22f)
                close()
            }
        }.build()
        return _messageCircle!!
    }

private var _messageCircle: ImageVector? = null
