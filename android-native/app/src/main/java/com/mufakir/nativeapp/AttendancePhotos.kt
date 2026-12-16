package com.mufakir.nativeapp

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URLEncoder

/**
 * صور الحضور المستلمة من برنامج «تسجيل الموظفين» على الكمبيوتر عبر الشبكة المحلية (عنوان IP + رقم سري).
 * تُحفظ على هذا الهاتف فقط ولا تُرفع إلى أي مكان، وتبقى بعد فصل الاتصال.
 */
object AttendancePhotos {
    class Row(val file: String, val date: String, val time: String, val kind: String, val name: String, val late: Int, val photo: Boolean)

    private val NAME_RE = Regex("^(\\d{4}-\\d{2}-\\d{2}) (\\d{2})-(\\d{2})-(\\d{2}) (حضور|انصراف) (.*) \\(رمز (.+?)\\)(?: تأخير (\\d+))?\\.(jpg|txt)$")
    private val MONTH_RE = Regex("^\\d{4}-\\d{2}$")
    // عناوين الشبكة المحلية فقط: لا يتصل التطبيق بأي عنوان على الإنترنت بدون تشفير
    private val PRIVATE_IP = Regex("^(10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|192\\.168\\.\\d{1,3}\\.\\d{1,3}|172\\.(1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3})$")

    private fun dir(ctx: Context) = File(ctx.filesDir, "attendance_photos").apply { mkdirs() }
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    fun readAll(ctx: Context): List<Row> {
        val out = ArrayList<Row>()
        dir(ctx).listFiles()?.filter { it.isDirectory && MONTH_RE.matches(it.name) }?.forEach { m ->
            m.listFiles()?.forEach { f ->
                val x = NAME_RE.matchEntire(f.name) ?: return@forEach
                val g = x.groupValues
                out.add(Row(m.name + "/" + f.name, g[1], g[2] + ":" + g[3], g[5], g[6], g[8].toIntOrNull() ?: 0, g[9] == "jpg"))
            }
        }
        return out
    }

    fun bitmap(ctx: Context, rel: String, maxPx: Int): Bitmap? {
        val p = rel.split("/")
        if (p.size != 2 || !MONTH_RE.matches(p[0]) || !NAME_RE.matches(p[1])) return null
        val f = File(File(dir(ctx), p[0]), p[1])
        if (!f.exists()) return null
        val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, b)
        var s = 1
        while (b.outWidth / (s * 2) >= maxPx && b.outHeight / (s * 2) >= maxPx) s *= 2
        return BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = s })
    }

    // طلب HTTP بسيط عبر مقبس مباشر (بدون السماح بالاتصال غير المشفّر لكل التطبيق)
    private fun get(host: String, port: Int, path: String): Pair<Int, ByteArray> {
        return Socket().use { s ->
            s.connect(InetSocketAddress(host, port), 5000)
            s.soTimeout = 30000
            s.getOutputStream().apply { write("GET $path HTTP/1.1\r\nHost: $host:$port\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII)); flush() }
            val all = s.getInputStream().readBytes()
            var i = 0
            while (i + 3 < all.size && !(all[i] == 13.toByte() && all[i + 1] == 10.toByte() && all[i + 2] == 13.toByte() && all[i + 3] == 10.toByte())) i++
            if (i + 3 >= all.size) throw IOException("bad")
            val head = String(all, 0, i, Charsets.ISO_8859_1)
            if (head.contains("transfer-encoding: chunked", ignoreCase = true)) throw IOException("chunked")
            val status = head.substringBefore("\r\n").split(" ").getOrNull(1)?.toIntOrNull() ?: 0
            status to all.copyOfRange(i + 4, all.size)
        }
    }

    /** يرجع (إجمالي الصور عند الكمبيوتر، الجديد المستلم الآن). */
    suspend fun pull(ctx: Context, hostRaw: String, pin: String): Pair<Int, Int> = withContext(Dispatchers.IO) {
        val h = hostRaw.trim()
        val host = h.substringBefore(":")
        val port = h.substringAfter(":", "7789").toIntOrNull() ?: 7789
        if (!PRIVATE_IP.matches(host)) throw CloudException("اكتب عنوان IP الظاهر في برنامج تسجيل الموظفين (يبدأ غالباً بـ 192.168).")
        if (pin.isBlank()) throw CloudException("اكتب الرقم السري.")
        val q = "pin=" + enc(pin.trim())
        try {
            val (st, body) = get(host, port, "/share/list?$q")
            if (st == 403) throw CloudException("الرقم السري غير صحيح أو المشاركة متوقفة.")
            if (st == 429) throw CloudException("محاولات كثيرة، انتظر قليلاً.")
            if (st != 200) throw CloudException("تعذّر الاتصال.")
            val arr = JSONArray(String(body, Charsets.UTF_8))
            var added = 0
            for (i in 0 until arr.length()) {
                val n = arr.optString(i)
                val p = n.split("/")
                if (p.size != 2 || !MONTH_RE.matches(p[0]) || !NAME_RE.matches(p[1])) continue
                val dest = File(File(dir(ctx), p[0]).apply { mkdirs() }, p[1])
                if (dest.exists()) continue
                val (fs, data) = get(host, port, "/share/file?$q&name=" + enc(n))
                if (fs == 200) { dest.writeBytes(data); added++ }
            }
            arr.length() to added
        } catch (e: IOException) {
            throw CloudException("تعذّر الاتصال: تأكد أن الهاتف على نفس الشبكة وأن المشاركة تعمل في برنامج تسجيل الموظفين.")
        }
    }
}

private class DayRow(val date: String, val name: String) {
    var inAt = ""; var outAt = ""; var late = 0; var absent = false; var inFile: String? = null; var outFile: String? = null
}

@Composable
private fun AttThumb(file: String?, onZoom: (String) -> Unit) {
    val ctx = LocalContext.current
    if (file == null) return
    val bmp = remember(file) { AttendancePhotos.bitmap(ctx, file, 160) }
    if (bmp != null) Image(bmp.asImageBitmap(), null, Modifier.size(56.dp).clip(RoundedCornerShape(8.dp)).clickable { onZoom(file) }, contentScale = ContentScale.Crop)
}

/** سجل الحضور الكامل: السجلات القديمة + صور برنامج «تسجيل الموظفين» بجانب كل يوم. */
@Composable
fun AttendancePhotosScreen(sm: StoreSummary?, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val prefs = remember { ctx.getSharedPreferences("att_photos", Context.MODE_PRIVATE) }
    var host by remember { mutableStateOf(prefs.getString("host", "") ?: "") }
    var pin by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var tick by remember { mutableStateOf(0) }
    var month by remember { mutableStateOf(todayStr().take(7)) }
    var who by remember { mutableStateOf("") }
    var zoom by remember { mutableStateOf<String?>(null) }
    val files = remember(tick) { AttendancePhotos.readAll(ctx) }

    val acc = sm?.settingsRaw?.optJSONObject("accounting")
    val empNames = HashMap<String, String>()
    acc?.optJSONArray("employees")?.let { a -> for (i in 0 until a.length()) a.optJSONObject(i)?.let { empNames[it.optString("id")] = it.optString("name") } }
    val map = LinkedHashMap<String, DayRow>()
    for (f in files) {
        val r = map.getOrPut(f.date + "|" + f.name) { DayRow(f.date, f.name) }
        if (f.kind == "حضور") { r.inAt = f.time; r.late = f.late; r.inFile = if (f.photo) f.file else null } else { r.outAt = f.time; r.outFile = if (f.photo) f.file else null }
    }
    acc?.optJSONArray("attendance")?.let { a ->
        for (i in 0 until a.length()) {
            val c = a.optJSONObject(i) ?: continue
            val name = empNames[c.optString("empId")] ?: continue
            val r = map.getOrPut(c.optString("date") + "|" + name) { DayRow(c.optString("date"), name) }
            if (r.inAt.isEmpty()) { r.inAt = c.optString("inAt"); r.late = c.optInt("lateMin", 0) }
            if (r.outAt.isEmpty()) r.outAt = c.optString("outAt")
            if (c.optBoolean("absent", false)) r.absent = true
        }
    }
    val names = (empNames.values + files.map { it.name }).filter { it.isNotEmpty() }.distinct()
    val rows = map.values.filter { it.date.startsWith(month) && (who.isEmpty() || it.name == who) }.sortedWith(compareByDescending<DayRow> { it.date }.thenBy { it.name })

    fun shift(d: Int) {
        val y = month.take(4).toInt(); val m = month.takeLast(2).toInt() - 1 + d
        val yy = y + Math.floorDiv(m, 12); val mm = Math.floorMod(m, 12) + 1
        month = "%04d-%02d".format(yy, mm)
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("سجل الحضور بالصور", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("لاستلام الصور: شغّل المشاركة في برنامج «تسجيل الموظفين» على الكمبيوتر (إعدادات المدير) ثم اكتب العنوان والرقم السري الظاهرَين هناك. الهاتف والكمبيوتر على نفس الشبكة. تبقى الصور على هذا الهاتف فقط.", fontSize = 11.sp, color = cs.onSurfaceVariant)
            OutlinedTextField(host, { host = it }, label = { Text("عنوان IP مثل 192.168.1.5:7789") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(pin, { pin = it }, label = { Text("الرقم السري") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword), modifier = Modifier.fillMaxWidth())
            Button(enabled = !busy, onClick = {
                val h = host; val p = pin
                busy = true; msg = null
                scope.launch {
                    msg = try {
                        val r = AttendancePhotos.pull(ctx, h, p)
                        prefs.edit().putString("host", h.trim()).apply()
                        tick++
                        true to (if (r.second > 0) "تم استلام ${r.second} صورة جديدة" else "لا توجد صور جديدة")
                    } catch (x: Exception) { false to x.msg }
                    busy = false
                }
            }, shape = RoundedCornerShape(14.dp)) { Text(if (busy) "جارٍ الاستلام..." else "استلام الصور") }
            msg?.let { Text(it.second, color = if (it.first) cs.primary else cs.error, fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = { shift(-1) }) { Text("‹") }
            Text(month, fontWeight = FontWeight.Bold)
            TextButton(onClick = { shift(1) }) { Text("›") }
        }
        androidx.compose.foundation.lazy.LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            item { FilterChip(selected = who.isEmpty(), onClick = { who = "" }, label = { Text("الكل") }) }
            items(names) { n -> FilterChip(selected = who == n, onClick = { who = n }, label = { Text(n) }) }
        }
        if (rows.isEmpty()) Text("لا توجد سجلات في هذا الشهر.", color = cs.onSurfaceVariant, fontSize = 13.sp)
        LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(rows) { r ->
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(cs.surface).padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row { Text(r.name, Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 14.sp); Text(r.date, fontSize = 12.sp, color = cs.onSurfaceVariant) }
                    Text(if (r.absent) "غائب" else "حضور ${r.inAt.ifEmpty { "—" }} · انصراف ${r.outAt.ifEmpty { "—" }}" + if (r.late > 0) " · تأخير ${r.late} د" else "", fontSize = 12.sp)
                    if (r.inFile != null || r.outFile != null) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { AttThumb(r.inFile) { zoom = it }; AttThumb(r.outFile) { zoom = it } }
                }
            }
        }
    }
    zoom?.let { z ->
        val bmp = remember(z) { AttendancePhotos.bitmap(ctx, z, 1200) }
        AlertDialog(onDismissRequest = { zoom = null }, confirmButton = { TextButton(onClick = { zoom = null }) { Text("إغلاق") } },
            text = { if (bmp != null) Image(bmp.asImageBitmap(), null, Modifier.fillMaxWidth(), contentScale = ContentScale.Fit) })
    }
}
