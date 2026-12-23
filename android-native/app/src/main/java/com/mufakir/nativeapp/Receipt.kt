package com.mufakir.nativeapp

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextDirectionHeuristics
import android.text.TextPaint
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale
import java.util.UUID

private fun rf(v: Double) = java.text.NumberFormat.getInstance(Locale.US).format(Math.round(v))

/** يرسم الوصل كصورة بعرض الطابعة الحرارية (384 = 58مم، 576 = 80مم). */
object ReceiptRenderer {
    fun render(inv: Inv, store: String, footer: String, width: Int): Bitmap {
        val pad = (width * 0.03f).toInt()
        val w = width - pad * 2
        val base = width / 24f
        val blocks = ArrayList<Pair<StaticLayout, Int>>() // تخطيط + مسافة بعده
        fun tp(size: Float, bold: Boolean = false) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK; textSize = size; typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT }
        fun add(t: String, size: Float = base, bold: Boolean = false, center: Boolean = false, gap: Int = 4) {
            if (t.isEmpty()) return
            val l = StaticLayout.Builder.obtain(t, 0, t.length, tp(size, bold), w)
                .setAlignment(if (center) Layout.Alignment.ALIGN_CENTER else Layout.Alignment.ALIGN_NORMAL)
                .setTextDirection(TextDirectionHeuristics.RTL).build()
            blocks.add(l to gap)
        }
        val sep = "-".repeat((w / (base * 0.55f)).toInt().coerceAtLeast(10))
        add(store.ifEmpty { "المتجر" }, base * 1.5f, true, true, 6)
        add("قائمة رقم: " + inv.number, base, true, true)
        add(inv.date + "   ·   " + (if (inv.credit) "آجل" else "نقدي"), base * 0.9f, center = true)
        if (inv.customerName.isNotEmpty()) add("الزبون: " + inv.customerName, base)
        if (inv.repName.isNotEmpty()) add("المندوب: " + inv.repName, base * 0.9f)
        add(sep, base * 0.9f, center = true, gap = 2)
        if (inv.items.isNotEmpty()) inv.items.forEach { it ->
            val q = it.qty - it.returned
            if (q <= 0 || it.hidden) return@forEach
            add(it.name + (if (it.gift) " (هدية)" else ""), base, true, gap = 0)
            val qs = (if (q % 1.0 == 0.0) q.toLong().toString() else q.toString()) + (if (it.unitType == "carton") " " + it.packLabel.ifEmpty { "كرتون" } else "")
            if (it.serials.isNotEmpty()) add("S/N: " + it.serials.joinToString(" , "), base * 0.8f, gap = 0)
            if (it.gift) add(qs + " مجاناً", base * 0.95f, gap = 6)
            else {
                val d = if (it.qty > 0) it.disc * q / it.qty else 0.0
                add(qs + " × " + rf(it.unitPrice) + " = " + rf(q * it.unitPrice - d) + (if (d > 0) "  (خصم " + rf(d) + ")" else ""), base * 0.95f, gap = 6)
            }
        } else inv.lines.forEach { add(it, base) }
        add(sep, base * 0.9f, center = true, gap = 2)
        if (inv.discount > 0) add("الخصم: " + rf(inv.discount), base)
        add("الإجمالي: " + rf(inv.total) + " د.ع", base * 1.3f, true)
        add("المدفوع: " + rf(inv.paid), base)
        if (inv.remaining > 0) add("الباقي: " + rf(inv.remaining), base, true)
        if (inv.customerId.isNotEmpty() && (inv.debtBefore != 0.0 || inv.debtAfter != 0.0)) {
            add("الدين السابق: " + rf(inv.debtBefore), base * 0.9f)
            add("إجمالي الدين: " + rf(inv.debtAfter), base, true)
        }
        if (inv.returned > 0) add("مرتجعات: " + rf(inv.returned), base * 0.9f)
        if (inv.seal.isNotEmpty()) add("رمز التحقق: " + inv.seal, base * 0.85f, center = true, gap = 6)
        add(footer.ifEmpty { "شكراً لتعاملكم معنا" }, base * 0.9f, center = true, gap = 8)
        val h = pad * 2 + blocks.sumOf { it.first.height + it.second } + (base * 2).toInt()
        val bmp = Bitmap.createBitmap(width, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp); c.drawColor(Color.WHITE)
        var y = pad.toFloat()
        for ((l, g) in blocks) { c.save(); c.translate(pad.toFloat(), y); l.draw(c); c.restore(); y += l.height + g }
        return bmp
    }
}

object Share {
    private fun dir(ctx: Context) = File(ctx.cacheDir, "share").apply { mkdirs() }
    private fun uri(ctx: Context, f: File) = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)

    fun image(ctx: Context, bmp: Bitmap, name: String) {
        val f = File(dir(ctx), "$name.png"); f.outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri(ctx, f)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "مشاركة الوصل"))
    }

    fun pdf(ctx: Context, bmp: Bitmap, name: String) {
        val doc = PdfDocument()
        val page = doc.startPage(PdfDocument.PageInfo.Builder(bmp.width, bmp.height, 1).create())
        page.canvas.drawBitmap(bmp, 0f, 0f, null); doc.finishPage(page)
        val f = File(dir(ctx), "$name.pdf"); f.outputStream().use { doc.writeTo(it) }; doc.close()
        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uri(ctx, f)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "مشاركة PDF"))
    }
}

/** طباعة على طابعة حرارية بلوتوث (ESC/POS، أمر الصورة النقطية GS v 0). */
object BtPrinter {
    private val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

    @SuppressLint("MissingPermission")
    fun paired(ctx: Context): List<Pair<String, String>> {
        val ad = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter ?: return emptyList()
        return try { ad.bondedDevices.map { (it.name ?: it.address) to it.address } } catch (e: SecurityException) { emptyList() }
    }

    @SuppressLint("MissingPermission")
    suspend fun print(ctx: Context, address: String, bmp: Bitmap) = withContext(Dispatchers.IO) {
        val ad = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager).adapter
        val dev = ad.getRemoteDevice(address)
        val sock = dev.createRfcommSocketToServiceRecord(SPP)
        try {
            ad.cancelDiscovery()
            sock.connect()
            val out = sock.outputStream
            out.write(byteArrayOf(0x1B, 0x40)) // تهيئة
            val wBytes = (bmp.width + 7) / 8
            val px = IntArray(bmp.width)
            var y = 0
            while (y < bmp.height) {
                val rows = Math.min(128, bmp.height - y)
                val buf = ByteArray(8 + wBytes * rows)
                buf[0] = 0x1D; buf[1] = 0x76; buf[2] = 0x30; buf[3] = 0
                buf[4] = (wBytes and 0xFF).toByte(); buf[5] = ((wBytes shr 8) and 0xFF).toByte()
                buf[6] = (rows and 0xFF).toByte(); buf[7] = ((rows shr 8) and 0xFF).toByte()
                for (r in 0 until rows) {
                    bmp.getPixels(px, 0, bmp.width, 0, y + r, bmp.width, 1)
                    for (x in 0 until bmp.width) {
                        val c = px[x]
                        val lum = (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000
                        if (lum < 128) { val i = 8 + r * wBytes + x / 8; buf[i] = (buf[i].toInt() or (0x80 shr (x % 8))).toByte() }
                    }
                }
                out.write(buf); out.flush()
                y += rows
            }
            out.write(byteArrayOf(0x0A, 0x0A, 0x0A, 0x1D, 0x56, 0x42, 0x00)) // تغذية وقص
            out.flush()
            Thread.sleep(400)
        } finally { try { sock.close() } catch (e: Exception) { } }
    }
}

object PrintPrefs {
    fun width(ctx: Context) = ctx.getSharedPreferences("mufakir_print", 0).getInt("w", 576)
    fun setWidth(ctx: Context, w: Int) = ctx.getSharedPreferences("mufakir_print", 0).edit().putInt("w", w).apply()
    fun printer(ctx: Context) = ctx.getSharedPreferences("mufakir_print", 0).getString("bt", null)
    fun setPrinter(ctx: Context, a: String) = ctx.getSharedPreferences("mufakir_print", 0).edit().putString("bt", a).apply()
}

@Composable
fun ReceiptDialog(inv: Inv, store: String, footer: String, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var width by remember { mutableStateOf(PrintPrefs.width(ctx)) }
    val bmp = remember(inv, width) { ReceiptRenderer.render(inv, store, footer, width) }
    var msg by remember { mutableStateOf<String?>(null) }
    var picking by remember { mutableStateOf(false) }
    val name = "receipt-" + inv.number.takeLast(9).replace(Regex("[^A-Za-z0-9-]"), "")

    fun btPrint(addr: String) {
        msg = "جارٍ الطباعة…"
        scope.launch { msg = try { BtPrinter.print(ctx, addr, bmp); PrintPrefs.setPrinter(ctx, addr); "تمت الطباعة ✓" } catch (e: Exception) { "تعذرت الطباعة: تأكد أن الطابعة مشغّلة ومقترنة وقريبة." } }
    }
    val perm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) picking = true else msg = "لا يمكن الطباعة بالبلوتوث بدون إذن." }
    fun startBt() {
        if (Build.VERSION.SDK_INT >= 31 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) perm.launch(Manifest.permission.BLUETOOTH_CONNECT)
        else picking = true
    }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("الوصل", fontSize = 16.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = width == 384, onClick = { width = 384; PrintPrefs.setWidth(ctx, 384) }, label = { Text("58 مم") })
                    FilterChip(selected = width == 576, onClick = { width = 576; PrintPrefs.setWidth(ctx, 576) }, label = { Text("80 مم") })
                }
                Column(Modifier.height(300.dp).fillMaxWidth().background(androidx.compose.ui.graphics.Color.White).verticalScroll(rememberScrollState())) {
                    Image(bmp.asImageBitmap(), "معاينة الوصل", Modifier.fillMaxWidth(), contentScale = ContentScale.FillWidth)
                }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilledTonalButton(onClick = { val a = PrintPrefs.printer(ctx); if (a != null) btPrint(a) else startBt() }) { Text("طابعة بلوتوث") }
                    FilledTonalButton(onClick = { try { androidx.print.PrintHelper(ctx).apply { scaleMode = androidx.print.PrintHelper.SCALE_MODE_FIT }.printBitmap(name, bmp) } catch (e: Exception) { msg = e.msg } }) { Text("طباعة") }
                    FilledTonalButton(onClick = { try { Share.image(ctx, bmp, name) } catch (e: Exception) { msg = e.msg } }) { Text("صورة") }
                    FilledTonalButton(onClick = { try { Share.pdf(ctx, bmp, name) } catch (e: Exception) { msg = e.msg } }) { Text("PDF") }
                }
                if (PrintPrefs.printer(ctx) != null) TextButton(onClick = { startBt() }) { Text("تغيير طابعة البلوتوث", fontSize = 12.sp) }
                if (msg != null) Text(msg!!, fontSize = 12.sp, color = cs.primary)
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("إغلاق") } },
    )
    if (picking) {
        val devs = remember { BtPrinter.paired(ctx) }
        AlertDialog(
            onDismissRequest = { picking = false },
            title = { Text("اختر الطابعة", fontSize = 16.sp) },
            text = {
                Column {
                    if (devs.isEmpty()) Text("لا توجد أجهزة مقترنة. اقرن الطابعة أولاً من إعدادات البلوتوث في الهاتف.", fontSize = 13.sp)
                    devs.forEach { (n, a) -> Text(n + "\n" + a, Modifier.fillMaxWidth().clickable { picking = false; btPrint(a) }.padding(vertical = 10.dp), fontSize = 14.sp) }
                }
            },
            confirmButton = { TextButton(onClick = { picking = false }) { Text("إغلاق") } },
        )
    }
}
