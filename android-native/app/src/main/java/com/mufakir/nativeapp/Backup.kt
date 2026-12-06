package com.mufakir.nativeapp

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

private val COLS = listOf("products", "customers", "invoices", "payments", "shifts")

object BackupRepo {
    /** نسخة كاملة بصيغة تطبيق الويب (products, customers, invoices, payments, settings) + الشفتات. */
    suspend fun export(s: Session): JSONObject {
        val cfg = s.cloud ?: CloudCfg.MAIN
        val out = JSONObject()
        var fromRows = false
        if (cfg.delta) {
            for (c in COLS) { val a = Cloud.getRows(cfg, "r_$c"); out.put(c, a); if (a.length() > 0) fromRows = true }
            if (fromRows) out.put("settings", Cloud.getDoc(cfg, "r_meta", "settings")?.optJSONObject("v") ?: JSONObject())
        }
        if (!fromRows) {
            val doc = Cloud.getDoc(cfg, "stores", "store_${s.uid}") ?: JSONObject()
            for (c in COLS) out.put(c, doc.optJSONArray(c) ?: JSONArray())
            out.put("settings", doc.optJSONObject("settings") ?: JSONObject())
        }
        out.put("exportedAt", SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).format(Date()))
        out.put("source", "mufakir-native")
        return out
    }

    /** استعادة بالدمج: تُضاف العناصر غير الموجودة (بالمعرّف) فقط، ولا يُستبدل ولا يُحذف شيء موجود. يرجع عدد المضاف لكل قسم. */
    suspend fun mergeRestore(s: Session, data: JSONObject): Map<String, Int> {
        val tx = Tx(s).init()
        val added = LinkedHashMap<String, Int>()
        val cfg = tx.cfg
        for (c in COLS) {
            val src = data.optJSONArray(c) ?: continue
            val have = HashSet<String>()
            if (tx.delta) { val rows = Cloud.getRows(cfg, "r_$c"); for (i in 0 until rows.length()) have.add(rows.getJSONObject(i).optString("id")) }
            else { val cur = Cloud.getDoc(cfg, "stores", "store_${s.uid}")?.optJSONArray(c); if (cur != null) for (i in 0 until cur.length()) have.add(cur.getJSONObject(i).optString("id")) }
            var n = 0
            for (i in 0 until src.length()) {
                val o = src.optJSONObject(i) ?: continue
                val id = o.optString("id"); if (id.isEmpty() || have.contains(id)) continue
                if (tx.delta) tx.add(c, o) else tx.addRaw(c, o)
                n++
            }
            added[c] = n
        }
        tx.commit()
        return added
    }

    fun zipImages(ctx: Context, out: java.io.OutputStream): Int {
        val dir = File(ctx.filesDir, "product_images")
        val files = dir.listFiles() ?: emptyArray()
        ZipOutputStream(out).use { z ->
            for (f in files) { z.putNextEntry(ZipEntry(f.name)); f.inputStream().use { it.copyTo(z) }; z.closeEntry() }
        }
        return files.size
    }

    fun unzipImages(ctx: Context, input: java.io.InputStream): Int {
        val dir = File(ctx.filesDir, "product_images").apply { mkdirs() }
        var n = 0
        ZipInputStream(input).use { z ->
            while (true) {
                val e = z.nextEntry ?: break
                val name = File(e.name).name
                if (!e.isDirectory && name.endsWith(".jpg", true)) { File(dir, name).outputStream().use { z.copyTo(it) }; n++ }
                z.closeEntry()
            }
        }
        return n
    }
}

@Composable
fun BackupScreen(session: Session, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<String?>(null) }
    val stamp = SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(Date())

    fun task(label: String, block: suspend () -> String) {
        busy = true; msg = label + "…"
        scope.launch { msg = try { block() } catch (e: Exception) { "تعذر التنفيذ: " + (e.message ?: "") }; busy = false }
    }

    val saveJson = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { u: Uri? ->
        if (u != null) task("جارٍ إنشاء النسخة") {
            val d = BackupRepo.export(session)
            withContext(Dispatchers.IO) { ctx.contentResolver.openOutputStream(u)!!.use { it.write(d.toString().toByteArray(Charsets.UTF_8)) } }
            "تم حفظ النسخة: " + COLS.joinToString("، ") { (d.optJSONArray(it)?.length() ?: 0).toString() + " " + labelOf(it) }
        }
    }
    val saveZip = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { u: Uri? ->
        if (u != null) task("جارٍ ضغط الصور") {
            val n = withContext(Dispatchers.IO) { ctx.contentResolver.openOutputStream(u)!!.use { BackupRepo.zipImages(ctx, it) } }
            "تم حفظ $n صورة في الملف."
        }
    }
    val openJson = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { u: Uri? ->
        if (u != null) task("جارٍ الاستعادة") {
            val txt = withContext(Dispatchers.IO) { ctx.contentResolver.openInputStream(u)!!.use { it.readBytes().toString(Charsets.UTF_8) } }
            val d = JSONObject(txt)
            val r = BackupRepo.mergeRestore(session, d)
            onChanged()
            "تمت الاستعادة (دمج): أُضيف " + r.entries.joinToString("، ") { it.value.toString() + " " + labelOf(it.key) }
        }
    }
    val openZip = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { u: Uri? ->
        if (u != null) task("جارٍ استعادة الصور") {
            val n = withContext(Dispatchers.IO) { ctx.contentResolver.openInputStream(u)!!.use { BackupRepo.unzipImages(ctx, it) } }
            onChanged()
            "تمت استعادة $n صورة."
        }
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState())) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("النسخ الاحتياطي والاستعادة", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        Spacer(Modifier.height(12.dp))
        Card2("نسخة البيانات (JSON)", "المواد والزبائن والقوائم والدفعات والشفتات والإعدادات، بصيغة تطبيق الويب. احفظها في الملفات أو جوجل درايف.") {
            Button(enabled = !busy, onClick = { saveJson.launch("mufakir-backup-$stamp.json") }, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text("إنشاء نسخة وحفظها") }
        }
        Card2("نسخة الصور (ZIP)", "صور المواد المحفوظة على هذا الهاتف (${LocalImages.count(ctx)} صورة).") {
            Button(enabled = !busy, onClick = { saveZip.launch("mufakir-images-$stamp.zip") }, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text("حفظ نسخة الصور") }
        }
        Card2("استعادة نسخة البيانات", "دمج آمن: تُضاف العناصر غير الموجودة فقط، ولا يُستبدل ولا يُحذف أي شيء موجود. (الإعدادات لا تُستعاد.)") {
            FilledTonalButton(enabled = !busy, onClick = { openJson.launch(arrayOf("application/json", "text/*", "application/octet-stream")) }, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text("اختيار ملف النسخة") }
        }
        Card2("استعادة الصور", "تُستعاد الصور إلى هذا الهاتف من ملف ZIP سابق.") {
            FilledTonalButton(enabled = !busy, onClick = { openZip.launch(arrayOf("application/zip", "application/octet-stream")) }, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text("اختيار ملف الصور") }
        }
        if (msg != null) Text(msg!!, fontSize = 13.sp, color = cs.primary, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(vertical = 12.dp))
        Spacer(Modifier.height(24.dp))
    }
}

private fun labelOf(k: String) = when (k) { "products" -> "مادة"; "customers" -> "زبون"; "invoices" -> "قائمة"; "payments" -> "سند"; "shifts" -> "شفت"; else -> k }

@Composable
private fun Card2(title: String, hint: String, content: @Composable () -> Unit) {
    val cs = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().padding(bottom = 12.dp).clip(RoundedCornerShape(22.dp)).background(cs.surface).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
        Text(hint, fontSize = 12.sp, color = cs.onSurfaceVariant)
        content()
    }
}
