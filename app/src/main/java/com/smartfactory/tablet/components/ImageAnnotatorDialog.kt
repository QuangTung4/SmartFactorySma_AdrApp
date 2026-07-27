package com.smartfactory.tablet.components

import android.graphics.Bitmap
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Paint as AndroidPaint
import android.graphics.Path as AndroidPath
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Crop
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Undo
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.smartfactory.tablet.theme.Background
import com.smartfactory.tablet.theme.Border
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnPrimary
import com.smartfactory.tablet.theme.Primary
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

private enum class AnnotTool { Draw, Rect, Oval, Arrow, Crop }

private sealed class AnnotStroke {
    data class Freehand(val points: List<Offset>, val color: Color, val width: Float) : AnnotStroke()
    data class ShapeRect(val start: Offset, val end: Offset, val color: Color, val width: Float) : AnnotStroke()
    data class ShapeOval(val start: Offset, val end: Offset, val color: Color, val width: Float) : AnnotStroke()
    data class ShapeArrow(val start: Offset, val end: Offset, val color: Color, val width: Float) : AnnotStroke()
}

@Composable
fun ImageAnnotatorDialog(
    source: Bitmap,
    onDismiss: () -> Unit,
    onConfirm: (Bitmap) -> Unit,
) {
    var working by remember(source) {
        mutableStateOf(source.copy(Bitmap.Config.ARGB_8888, true))
    }
    val strokes = remember { mutableStateListOf<AnnotStroke>() }
    var tool by remember { mutableStateOf(AnnotTool.Draw) }
    var draft by remember { mutableStateOf<AnnotStroke?>(null) }
    var canvasSize by remember { mutableStateOf(IntSize.Zero) }
    val ink = Color(0xFFE53935)
    val strokeW = 4f

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Background)
                .padding(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                TextButton(onClick = onDismiss) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null)
                    Text("Hủy", modifier = Modifier.padding(start = 4.dp))
                }
                Text("Chỉnh ảnh", style = MaterialTheme.typography.titleMedium)
                TextButton(
                    onClick = {
                        val out = exportAnnotated(working, strokes, canvasSize)
                        onConfirm(out)
                    },
                ) {
                    Icon(Icons.Filled.Check, contentDescription = null, tint = Primary)
                    Text("Gửi", color = Primary, modifier = Modifier.padding(start = 4.dp))
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                ToolChip("Vẽ", tool == AnnotTool.Draw, Icons.Filled.Edit) { tool = AnnotTool.Draw }
                ToolChip("Khung", tool == AnnotTool.Rect, null) { tool = AnnotTool.Rect }
                ToolChip("Oval", tool == AnnotTool.Oval, null) { tool = AnnotTool.Oval }
                ToolChip("Mũi tên", tool == AnnotTool.Arrow, null) { tool = AnnotTool.Arrow }
                ToolChip("Cắt", tool == AnnotTool.Crop, Icons.Filled.Crop) { tool = AnnotTool.Crop }
                ToolChip("Undo", false, Icons.Filled.Undo) {
                    if (strokes.isNotEmpty()) strokes.removeAt(strokes.lastIndex)
                    draft = null
                }
            }

            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .border(1.dp, Border, RoundedCornerShape(12.dp))
                    .background(Color.Black.copy(alpha = 0.04f)),
                contentAlignment = Alignment.Center,
            ) {
                val imageBitmap = remember(working) { working.asImageBitmap() }
                Canvas(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(8.dp)
                        .onSizeChanged { canvasSize = it }
                        .pointerInput(tool, working) {
                            detectDragGestures(
                                onDragStart = { pos ->
                                    draft = when (tool) {
                                        AnnotTool.Draw -> AnnotStroke.Freehand(listOf(pos), ink, strokeW)
                                        AnnotTool.Rect, AnnotTool.Crop -> AnnotStroke.ShapeRect(pos, pos, ink, strokeW)
                                        AnnotTool.Oval -> AnnotStroke.ShapeOval(pos, pos, ink, strokeW)
                                        AnnotTool.Arrow -> AnnotStroke.ShapeArrow(pos, pos, ink, strokeW)
                                    }
                                },
                                onDrag = { change, _ ->
                                    change.consume()
                                    val pos = change.position
                                    draft = when (val d = draft) {
                                        is AnnotStroke.Freehand -> d.copy(points = d.points + pos)
                                        is AnnotStroke.ShapeRect -> d.copy(end = pos)
                                        is AnnotStroke.ShapeOval -> d.copy(end = pos)
                                        is AnnotStroke.ShapeArrow -> d.copy(end = pos)
                                        null -> null
                                    }
                                },
                                onDragEnd = {
                                    val d = draft ?: return@detectDragGestures
                                    if (tool == AnnotTool.Crop && d is AnnotStroke.ShapeRect) {
                                        val cropped = applyCrop(working, d.start, d.end, canvasSize)
                                        if (cropped != null) {
                                            working = cropped
                                            strokes.clear()
                                        }
                                    } else {
                                        strokes.add(d)
                                    }
                                    draft = null
                                },
                                onDragCancel = { draft = null },
                            )
                        },
                ) {
                    val dst = fitRect(Size(working.width.toFloat(), working.height.toFloat()), size)
                    drawImage(
                        image = imageBitmap,
                        dstOffset = androidx.compose.ui.unit.IntOffset(dst.left.toInt(), dst.top.toInt()),
                        dstSize = androidx.compose.ui.unit.IntSize(dst.width.toInt(), dst.height.toInt()),
                    )
                    (strokes + listOfNotNull(draft)).forEach { drawStroke(it) }
                }
            }

            Text(
                "Kéo để vẽ / khung / mũi tên. Tool Cắt: kéo vùng rồi thả.",
                color = Muted,
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
    }
}

@Composable
private fun ToolChip(
    label: String,
    selected: Boolean,
    icon: androidx.compose.ui.graphics.vector.ImageVector?,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .background(if (selected) Primary else Color.Transparent, RoundedCornerShape(10.dp))
            .border(1.dp, if (selected) Primary else Border, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (icon != null) {
            Icon(
                icon,
                contentDescription = null,
                tint = if (selected) OnPrimary else Muted,
                modifier = Modifier.size(16.dp),
            )
        }
        Text(
            label,
            color = if (selected) OnPrimary else MaterialTheme.colorScheme.onSurface,
            style = MaterialTheme.typography.labelMedium,
        )
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawStroke(stroke: AnnotStroke) {
    when (stroke) {
        is AnnotStroke.Freehand -> {
            if (stroke.points.size < 2) return
            val path = Path()
            path.moveTo(stroke.points.first().x, stroke.points.first().y)
            stroke.points.drop(1).forEach { path.lineTo(it.x, it.y) }
            drawPath(
                path,
                color = stroke.color,
                style = Stroke(width = stroke.width, cap = StrokeCap.Round, join = StrokeJoin.Round),
            )
        }
        is AnnotStroke.ShapeRect -> {
            val l = min(stroke.start.x, stroke.end.x)
            val t = min(stroke.start.y, stroke.end.y)
            val r = max(stroke.start.x, stroke.end.x)
            val b = max(stroke.start.y, stroke.end.y)
            drawRect(
                color = stroke.color,
                topLeft = Offset(l, t),
                size = Size(r - l, b - t),
                style = Stroke(width = stroke.width),
            )
        }
        is AnnotStroke.ShapeOval -> {
            val l = min(stroke.start.x, stroke.end.x)
            val t = min(stroke.start.y, stroke.end.y)
            val r = max(stroke.start.x, stroke.end.x)
            val b = max(stroke.start.y, stroke.end.y)
            drawOval(
                color = stroke.color,
                topLeft = Offset(l, t),
                size = Size(r - l, b - t),
                style = Stroke(width = stroke.width),
            )
        }
        is AnnotStroke.ShapeArrow -> {
            drawLine(stroke.color, stroke.start, stroke.end, stroke.width, StrokeCap.Round)
            val angle = atan2(stroke.end.y - stroke.start.y, stroke.end.x - stroke.start.x)
            val len = 18f
            val a1 = angle - Math.PI.toFloat() / 6f
            val a2 = angle + Math.PI.toFloat() / 6f
            drawLine(
                stroke.color,
                stroke.end,
                Offset(stroke.end.x - len * cos(a1), stroke.end.y - len * sin(a1)),
                stroke.width,
                StrokeCap.Round,
            )
            drawLine(
                stroke.color,
                stroke.end,
                Offset(stroke.end.x - len * cos(a2), stroke.end.y - len * sin(a2)),
                stroke.width,
                StrokeCap.Round,
            )
        }
    }
}

private fun fitRect(src: Size, dst: Size): Rect {
    if (src.width <= 0f || src.height <= 0f || dst.width <= 0f || dst.height <= 0f) {
        return Rect(0f, 0f, dst.width, dst.height)
    }
    val scale = min(dst.width / src.width, dst.height / src.height)
    val w = src.width * scale
    val h = src.height * scale
    val left = (dst.width - w) / 2f
    val top = (dst.height - h) / 2f
    return Rect(left, top, left + w, top + h)
}

private fun applyCrop(
    bitmap: Bitmap,
    start: Offset,
    end: Offset,
    canvasSize: IntSize,
): Bitmap? {
    if (canvasSize.width <= 0 || canvasSize.height <= 0) return null
    val fit = fitRect(
        Size(bitmap.width.toFloat(), bitmap.height.toFloat()),
        Size(canvasSize.width.toFloat(), canvasSize.height.toFloat()),
    )
    if (fit.width <= 1f || fit.height <= 1f) return null
    val l = ((min(start.x, end.x) - fit.left) / fit.width * bitmap.width).toInt().coerceIn(0, bitmap.width - 1)
    val t = ((min(start.y, end.y) - fit.top) / fit.height * bitmap.height).toInt().coerceIn(0, bitmap.height - 1)
    val r = ((max(start.x, end.x) - fit.left) / fit.width * bitmap.width).toInt().coerceIn(l + 1, bitmap.width)
    val b = ((max(start.y, end.y) - fit.top) / fit.height * bitmap.height).toInt().coerceIn(t + 1, bitmap.height)
    if (r - l < 8 || b - t < 8) return null
    return Bitmap.createBitmap(bitmap, l, t, r - l, b - t)
}

private fun exportAnnotated(
    bitmap: Bitmap,
    strokes: List<AnnotStroke>,
    canvasSize: IntSize,
): Bitmap {
    val out = bitmap.copy(Bitmap.Config.ARGB_8888, true)
    if (strokes.isEmpty() || canvasSize.width <= 0 || canvasSize.height <= 0) return out
    val fit = fitRect(
        Size(bitmap.width.toFloat(), bitmap.height.toFloat()),
        Size(canvasSize.width.toFloat(), canvasSize.height.toFloat()),
    )
    val sx = bitmap.width / fit.width
    val sy = bitmap.height / fit.height
    val canvas = AndroidCanvas(out)
    val paint = AndroidPaint().apply {
        isAntiAlias = true
        style = AndroidPaint.Style.STROKE
        strokeCap = AndroidPaint.Cap.ROUND
        strokeJoin = AndroidPaint.Join.ROUND
    }
    fun map(o: Offset) = Offset((o.x - fit.left) * sx, (o.y - fit.top) * sy)
    strokes.forEach { stroke ->
        when (stroke) {
            is AnnotStroke.Freehand -> {
                paint.color = android.graphics.Color.RED
                paint.strokeWidth = stroke.width * sx
                val path = AndroidPath()
                val pts = stroke.points.map(::map)
                if (pts.isEmpty()) return@forEach
                path.moveTo(pts.first().x, pts.first().y)
                pts.drop(1).forEach { path.lineTo(it.x, it.y) }
                canvas.drawPath(path, paint)
            }
            is AnnotStroke.ShapeRect -> {
                paint.color = android.graphics.Color.RED
                paint.strokeWidth = stroke.width * sx
                val a = map(stroke.start)
                val b = map(stroke.end)
                canvas.drawRect(
                    min(a.x, b.x),
                    min(a.y, b.y),
                    max(a.x, b.x),
                    max(a.y, b.y),
                    paint,
                )
            }
            is AnnotStroke.ShapeOval -> {
                paint.color = android.graphics.Color.RED
                paint.strokeWidth = stroke.width * sx
                val a = map(stroke.start)
                val b = map(stroke.end)
                canvas.drawOval(
                    min(a.x, b.x),
                    min(a.y, b.y),
                    max(a.x, b.x),
                    max(a.y, b.y),
                    paint,
                )
            }
            is AnnotStroke.ShapeArrow -> {
                paint.color = android.graphics.Color.RED
                paint.strokeWidth = stroke.width * sx
                val a = map(stroke.start)
                val b = map(stroke.end)
                canvas.drawLine(a.x, a.y, b.x, b.y, paint)
                val angle = atan2(b.y - a.y, b.x - a.x)
                val len = 18f * sx
                val a1 = angle - Math.PI.toFloat() / 6f
                val a2 = angle + Math.PI.toFloat() / 6f
                canvas.drawLine(b.x, b.y, b.x - len * cos(a1), b.y - len * sin(a1), paint)
                canvas.drawLine(b.x, b.y, b.x - len * cos(a2), b.y - len * sin(a2), paint)
            }
        }
    }
    return out
}
