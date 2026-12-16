package com.mufakir.nativeapp

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONObject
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
import androidx.compose.runtime.LaunchedEffect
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
import java.security.MessageDigest
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager
import android.annotation.SuppressLint

/**
 * صور الحضور المستلمة من برنامج «تسجيل الموظفين» على الكمبيوتر عبر الشبكة المحلية بمفتاح مشاركة واحد، والاتصال مشفّر ومثبّت ببصمة الشهادة.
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

    private val KEY_RE = Regex("^(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{1,5})-(\\d{6})-([0-9a-f]{32})$")
    private class Key(val host: String, val port: Int, val pin: String, val fp: String)

    // اتصال TLS لا يُرسَل عليه أي شيء قبل مطابقة بصمة الشهادة مع المفتاح (الشهادة ذاتية لذلك لا تُفحص بالطريقة المعتادة)
    @SuppressLint("TrustAllX509TrustManager", "CustomX509TrustManager")
    private fun get(k: Key, path: String): Pair<Int, ByteArray> {
        val tm = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
            override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }
        val ssl = SSLContext.getInstance("TLS").apply { init(null, arrayOf<TrustManager>(tm), null) }
        val raw = Socket()
        raw.connect(InetSocketAddress(k.host, k.port), 5000)
        raw.soTimeout = 30000
        return (ssl.socketFactory.createSocket(raw, k.host, k.port, true) as SSLSocket).use { s ->
            s.startHandshake()
            val got = MessageDigest.getInstance("SHA-256").digest(s.session.peerCertificates[0].encoded).joinToString("") { "%02x".format(it) }.take(32)
            if (got != k.fp) throw IOException("fp")
            s.outputStream.apply { write("GET $path HTTP/1.1\r\nHost: ${k.host}:${k.port}\r\nX-Pin: ${k.pin}\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII)); flush() }
            val inp = s.inputStream.buffered()
            val hb = java.io.ByteArrayOutputStream()
            var last = 0
            while (last != 0x0D0A0D0A) {
                val c = inp.read()
                if (c < 0 || hb.size() > 16384) throw IOException("bad")
                hb.write(c); last = (last shl 8) or c
            }
            val head = String(hb.toByteArray(), Charsets.ISO_8859_1)
            val status = head.substringBefore("\r\n").split(" ").getOrNull(1)?.toIntOrNull() ?: 0
            val len = Regex("(?i)content-length: *(\\d+)").find(head)?.groupValues?.get(1)?.toIntOrNull() ?: if (status == 200) throw IOException("len") else 0
            if (len > 30_000_000) throw IOException("big")
            val body = ByteArray(len)
            var off = 0
            while (off < len) { val r = inp.read(body, off, len - off); if (r < 0) throw IOException("short"); off += r }
            status to body
        }
    }

    /** يرجع (إجمالي الصور عند الكمبيوتر، الجديد المستلم الآن). */
    suspend fun pull(ctx: Context, keyRaw: String): Pair<Int, Int> = withContext(Dispatchers.IO) {
        val m = KEY_RE.matchEntire(keyRaw.trim().lowercase()) ?: throw CloudException("مفتاح المشاركة غير صحيح. انسخه كاملاً من برنامج تسجيل الموظفين.")
        val port = m.groupValues[2].toIntOrNull() ?: 0
        if (!PRIVATE_IP.matches(m.groupValues[1]) || port !in 1..65535) throw CloudException("مفتاح المشاركة غير صحيح. انسخه كاملاً من برنامج تسجيل الموظفين.")
        val k = Key(m.groupValues[1], port, m.groupValues[3], m.groupValues[4])
        try {
            val (st, body) = get(k, "/share/list")
            if (st == 403) throw CloudException("المفتاح غير صحيح أو المشاركة متوقفة.")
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
                val (fs, data) = get(k, "/share/file?name=" + enc(n))
                if (fs == 200) { dest.writeBytes(data); added++ }
            }
            arr.length() to added
        } catch (e: IOException) {
            throw CloudException("تعذّر الاتصال: تأكد أن الهاتف على نفس الشبكة وأن المشاركة تعمل، وأن المفتاح حديث.")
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
fun AttendancePhotosScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val prefs = remember { ctx.getSharedPreferences("att_photos", Context.MODE_PRIVATE) }
    var key by remember { mutableStateOf(prefs.getString("key", "") ?: "") }
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var tick by remember { mutableStateOf(0) }
    var month by remember { mutableStateOf(todayStr().take(7)) }
    var who by remember { mutableStateOf("") }
    var zoom by remember { mutableStateOf<String?>(null) }
    val files = remember(tick) { AttendancePhotos.readAll(ctx) }
    var cloudRecs by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    LaunchedEffect(tick) { if (session.cloud != null) try { cloudRecs = StaffCloud.readAttendance(session) } catch (e: Exception) { } }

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
    for (c in cloudRecs) {
        val name = empNames[c.optString("empId")] ?: continue
        val r = map.getOrPut(c.optString("date") + "|" + name) { DayRow(c.optString("date"), name) }
        if (r.inAt.isEmpty()) { r.inAt = c.optString("inAt"); r.late = c.optInt("lateMin", 0) }
        if (r.outAt.isEmpty()) r.outAt = c.optString("outAt")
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
            Text("لاستلام الصور: شغّل المشاركة في برنامج «تسجيل الموظفين» على الكمبيوتر (إعدادات المدير) ثم انسخ مفتاح المشاركة الظاهر هناك وألصقه هنا. الاتصال مشفّر. الهاتف والكمبيوتر على نفس الشبكة. تبقى الصور على هذا الهاتف فقط.", fontSize = 11.sp, color = cs.onSurfaceVariant)
            OutlinedTextField(key, { key = it }, label = { Text("مفتاح المشاركة") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
            Button(enabled = !busy, onClick = {
                val h = key
                busy = true; msg = null
                scope.launch {
                    msg = try {
                        val r = AttendancePhotos.pull(ctx, h)
                        prefs.edit().putString("key", h.trim()).apply()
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
