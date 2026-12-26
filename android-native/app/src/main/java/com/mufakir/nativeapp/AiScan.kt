package com.mufakir.nativeapp

import android.Manifest
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

private class ScanRow(name: String, qty: String, val unit: String, val price: Double, barcode: String, val conf: Double) {
    var name by mutableStateOf(name)
    var barcode by mutableStateOf(barcode)
    var qty by mutableStateOf(qty)
    var on by mutableStateOf(true)
    /** مادة موجودة في مخزنك اخترتَ أنها هي نفسها (باسم مختلف) */
    var link by mutableStateOf<Prod?>(null)
    var linking by mutableStateOf(false)
}

private val UNIT_AR = mapOf("piece" to "قطعة", "dozen" to "درزن", "carton" to "كرتون", "kg" to "كغم", "other" to "")

/** قراءة صورة فاتورة/قائمة بالذكاء الاصطناعي ثم إضافة موادها للمخزون بعد مراجعتك. */
@Composable
fun AiScanScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit) {
    val ctx = LocalContext.current
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<String?>(null) }
    var supplier by remember { mutableStateOf("") }
    val rows = remember { mutableStateListOf<ScanRow>() }
    val prods = sm?.items ?: emptyList()

    fun scan(bytes: ByteArray) {
        busy = true; msg = null; rows.clear()
        scope.launch {
            try {
                val body = JSONObject().put("image", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)).put("mime", "image/jpeg")
                    .put("storeId", session.uid).put("uid", session.uid).put("passwordHash", session.pwHash).put("printed", false)
                val main = CloudCfg.MAIN
                val (code, txt) = Cloud.postJsonText(main.url + "/functions/v1/scan-items", main.key, body)
                val j = try { JSONObject(txt) } catch (e: Exception) { JSONObject() }
                if (code !in 200..299) throw CloudException(when {
                    code == 429 -> "وصلت للحد المسموح من القراءات حالياً. حاول لاحقاً."
                    code == 403 -> "قراءة الصور بالذكاء الاصطناعي غير مفعّلة لحسابك."
                    code == 413 -> "الصورة كبيرة جداً."
                    code == 503 || code == 502 -> "الخدمة مشغولة الآن. أعد المحاولة بعد قليل."
                    else -> "تعذّرت قراءة الصورة. جرّب صورة أوضح."
                })
                supplier = j.optString("supplierName", "")
                val a = j.optJSONArray("items") ?: JSONArray()
                for (i in 0 until a.length()) {
                    val o = a.optJSONObject(i) ?: continue
                    val q = o.optDouble("quantity", 1.0)
                    rows.add(ScanRow(o.optString("name"), if (q % 1.0 == 0.0) q.toLong().toString() else q.toString(), o.optString("unit", "piece"), o.optDouble("unitPrice", 0.0), o.optString("barcode"), o.optDouble("confidence", 0.5)))
                }
                if (rows.isEmpty()) msg = "لم أجد مواد مقروءة في الصورة."
            } catch (e: Exception) { msg = e.msg }
            busy = false
        }
    }
    fun fromBitmapFile(read: () -> android.graphics.Bitmap?) {
        val bmp = try { read() } catch (e: Throwable) { null }
        if (bmp == null) { msg = "تعذر قراءة الصورة."; return }
        val k = 1600f / Math.max(bmp.width, bmp.height).coerceAtLeast(1)
        val b = if (k < 1f) android.graphics.Bitmap.createScaledBitmap(bmp, (bmp.width * k).toInt(), (bmp.height * k).toInt(), true) else bmp
        val bo = java.io.ByteArrayOutputStream(); b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 82, bo)
        scan(bo.toByteArray())
    }
    val camFile = remember { File(File(ctx.cacheDir, "cam").apply { mkdirs() }, "scan.jpg") }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok: Boolean -> if (ok) fromBitmapFile { android.graphics.BitmapFactory.decodeFile(camFile.absolutePath) } }
    fun openCamera() { try { camera.launch(androidx.core.content.FileProvider.getUriForFile(ctx, ctx.packageName + ".files", camFile)) } catch (e: Throwable) { msg = "تعذر فتح الكاميرا على هذا الجهاز." } }
    val perm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) openCamera() else msg = "لا يمكن استخدام الكاميرا بدون إذن." }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { u: Uri? ->
        if (u != null) fromBitmapFile { ctx.contentResolver.openInputStream(u)?.use { android.graphics.BitmapFactory.decodeStream(it) } }
    }

    fun apply() {
        busy = true; msg = null
        scope.launch {
            try {
                val lines = JSONArray()
                for (r in rows.filter { it.on }) {
                    val q = r.qty.replace(",", "").toDoubleOrNull() ?: 0.0
                    if (!(q > 0)) continue
                    val m = r.link ?: ListCopy.match(prods, r.barcode, r.name)
                    val f = when (r.unit) {
                        "carton" -> (m?.perCarton ?: 0.0).let { if (it > 0) it else 1.0 }
                        "dozen" -> (m?.perDozen ?: 0.0).let { if (it > 0) it else 12.0 }
                        else -> 1.0
                    }
                    lines.put(JSONObject().put("code", m?.code ?: r.barcode).put("name", m?.name ?: r.name).put("qty", q * f).put("unit", "قطعة").put("costPrice", if (r.price > 0) r.price / f else 0.0))
                }
                if (lines.length() == 0) throw CloudException("لا توجد مواد محددة بكميات صحيحة.")
                val n = BranchInbox.addStock(session, prods, lines, 1)
                rows.clear(); msg = "تمت إضافة $n مادة إلى المخزون."; onChanged()
            } catch (e: Exception) { msg = e.msg }
            busy = false
        }
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("قراءة فاتورة بالذكاء الاصطناعي", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        Text("صوّر قائمة المورد أو فاتورة الشراء، وتُقرأ موادها وكمياتها. راجعها ثم أضفها إلى المخزون (الموجود تزيد كميته، والجديد يُنشأ).", fontSize = 12.sp, color = cs.onSurfaceVariant)
        Row(Modifier.padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilledTonalButton(enabled = !busy, onClick = { perm.launch(Manifest.permission.CAMERA) }) { Text("📷 تصوير") }
            FilledTonalButton(enabled = !busy, onClick = { try { gallery.launch("image/*") } catch (e: Throwable) { msg = "تعذر فتح المعرض." } }) { Text("🖼 من المعرض") }
        }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        msg?.let { Text(it, color = cs.primary, fontSize = 13.sp, modifier = Modifier.padding(vertical = 4.dp)) }
        if (supplier.isNotEmpty() && rows.isNotEmpty()) Text("المورد: $supplier", fontSize = 12.sp, color = cs.onSurfaceVariant)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            rows.forEach { r ->
                val found = r.link ?: ListCopy.match(prods, r.barcode, r.name)
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(cs.surface).padding(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(r.on, { r.on = it })
                        OutlinedTextField(r.name, { r.name = it }, singleLine = false, maxLines = 2, label = { Text("اسم المادة") }, modifier = Modifier.weight(1f))
                        Spacer(Modifier.width(6.dp))
                        OutlinedTextField(r.qty, { r.qty = it }, singleLine = true, modifier = Modifier.width(72.dp))
                        Text(UNIT_AR[r.unit] ?: "", fontSize = 11.sp, modifier = Modifier.padding(start = 4.dp))
                    }
                    Text((if (r.link != null) "مرتبطة بمادتك: " + r.link!!.name else if (found != null) "موجودة في مخزنك" else "مادة جديدة") + (if (r.conf < 0.6) " · قراءة غير مؤكدة" else "") + (if (r.price > 0) " · سعر " + r.price.toLong() else ""), fontSize = 10.sp, color = if (r.conf < 0.6) cs.error else cs.onSurfaceVariant, modifier = Modifier.padding(horizontal = 4.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (r.link != null) TextButton(onClick = { r.link = null }) { Text("إلغاء الربط", fontSize = 12.sp) }
                        else TextButton(onClick = { r.linking = !r.linking }) { Text("🔗 هذه مادة موجودة باسم آخر", fontSize = 12.sp) }
                        if (found == null) TextButton(onClick = {
                            try { GmsBarcodeScanning.getClient(ctx).startScan().addOnSuccessListener { b: Barcode -> b.rawValue?.let { v -> r.barcode = v } } } catch (e: Throwable) { msg = "تعذر فتح ماسح الباركود." }
                        }) { Text(if (r.barcode.isBlank()) "📷 إضافة باركود" else "📷 باركود: " + r.barcode, fontSize = 12.sp) }
                    }
                    if (r.linking && r.link == null) {
                        SearchPicker("اختر مادتك الموجودة", "", prods.map { it.name }.distinct(), { n -> prods.firstOrNull { it.name == n }?.let { r.link = it; r.linking = false } })
                    }
                }
            }
        }
        if (rows.isNotEmpty()) Button(onClick = { apply() }, enabled = !busy, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp)) { Text("إضافة المحدد إلى المخزون") }
    }
}
