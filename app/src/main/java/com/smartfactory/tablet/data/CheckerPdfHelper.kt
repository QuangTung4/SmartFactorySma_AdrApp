package com.smartfactory.tablet.data

import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import java.io.File
import java.io.FileOutputStream

object CheckerPdfHelper {
    fun writeSummaryPdf(
        outFile: File,
        title: String,
        subtitle: String,
        summary: CheckerSummaryTotals,
        rows: List<CheckerSummaryRow>,
    ) {
        val doc = PdfDocument()
        val pageWidth = 595
        val pageHeight = 842
        val paint = Paint().apply {
            isAntiAlias = true
            textSize = 11f
            color = 0xFF111111.toInt()
        }
        val titlePaint = Paint(paint).apply {
            textSize = 16f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val small = Paint(paint).apply { textSize = 9f }

        var pageNumber = 1
        var page = doc.startPage(PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNumber).create())
        var canvas = page.canvas
        var y = 40f

        fun newPage() {
            doc.finishPage(page)
            pageNumber += 1
            page = doc.startPage(PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNumber).create())
            canvas = page.canvas
            y = 40f
        }

        fun ensure(space: Float) {
            if (y + space > pageHeight - 40f) newPage()
        }

        canvas.drawText(title, 40f, y, titlePaint)
        y += 22f
        canvas.drawText(subtitle, 40f, y, paint)
        y += 18f
        canvas.drawText(
            "OK ${summary.ok} · NG ${summary.ng} · MISSING ${summary.missing} · Chưa kiểm ${summary.unchecked} · Compliance ${summary.compliance}%",
            40f,
            y,
            paint,
        )
        y += 24f

        val header = listOf("STT", "Mã", "Thiết bị", "Bộ phận", "TT", "Người kiểm")
        val cols = floatArrayOf(40f, 70f, 150f, 260f, 400f, 450f)
        ensure(16f)
        header.forEachIndexed { i, h -> canvas.drawText(h, cols[i], y, small) }
        y += 14f

        rows.forEachIndexed { index, row ->
            ensure(14f)
            val line = listOf(
                (index + 1).toString(),
                row.deviceCode.take(10),
                row.deviceName.take(18),
                row.zoneCode.take(8),
                row.reportStatus.uppercase().take(8),
                (row.checkedBy ?: "—").take(14),
            )
            line.forEachIndexed { i, cell -> canvas.drawText(cell, cols[i], y, small) }
            y += 12f
        }

        doc.finishPage(page)
        FileOutputStream(outFile).use { doc.writeTo(it) }
        doc.close()
    }
}
