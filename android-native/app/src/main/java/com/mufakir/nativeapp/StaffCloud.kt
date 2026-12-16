package com.mufakir.nativeapp

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** ربط برنامج «تسجيل الموظفين» بحساب المحل (نفس منطق نسخة الويندوز): مفتاح خاص بالبرنامج، قائمة موظفين برموز مجزّأة، وقراءة سجل الحضور. */
object StaffCloud {
    private fun iso(): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())
    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    private fun sha256(s: String) = hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)))
    private fun rnd(n: Int) = hex(ByteArray(n).also { SecureRandom().nextBytes(it) })

    /** PBKDF2-SHA256، 50000 دورة، 32 بايت، الملح نص hex: نفس معاملات برنامج التسجيل ونسخة الويندوز. */
    private fun pbkdf2(code: String, salt: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(code.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        mac.update(salt.toByteArray(Charsets.UTF_8))
        mac.update(byteArrayOf(0, 0, 0, 1))
        var u = mac.doFinal()
        val t = u.copyOf()
        for (i in 1 until 50000) {
            u = mac.doFinal(u)
            for (j in t.indices) t[j] = (t[j].toInt() xor u[j].toInt()).toByte()
        }
        return hex(t)
    }

    private fun cfg(s: Session): CloudCfg = s.cloud ?: throw CloudException("غير متاح لحسابك")
    private suspend fun put(s: Session, col: String, id: String, d: JSONObject) { d.put("updatedAt", iso()); Cloud.upsertDoc(cfg(s), col, id, d) }

    suspend fun keyCount(s: Session): Int = Cloud.getDoc(cfg(s), "r_staff", "keys")?.optJSONArray("keys")?.length() ?: 0

    /** مفتاح جديد (يبقى آخر 4 مفاتيح فعّالة). المخزّن في السحابة تجزئته فقط. صيغة MFK2: عنوان سحابة المحل + مفتاحها العام + السرّ (نفس صيغة ويندوز). */
    suspend fun createKey(s: Session): String {
        val secret = rnd(32)
        val old = Cloud.getDoc(cfg(s), "r_staff", "keys")?.optJSONArray("keys") ?: JSONArray()
        val keys = JSONArray()
        for (i in maxOf(0, old.length() - 3) until old.length()) keys.put(old.get(i))
        keys.put(JSONObject().put("hash", sha256(secret)).put("at", iso()))
        put(s, "r_staff", "keys", JSONObject().put("keys", keys))
        val c = cfg(s)
        val j = JSONObject().put("r", c.url).put("k", c.key).put("s", secret).toString()
        return "MFK2-" + Base64.encodeToString(j.toByteArray(Charsets.UTF_8), Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    }

    suspend fun revoke(s: Session) { put(s, "r_staff", "keys", JSONObject().put("keys", JSONArray())) }

    /** ينشر الموظفين لبرنامج التسجيل: اسم + رقم مرجعي + تجزئة الرمز + بصمة الوجه (بلا رمز صريح). يحافظ على الملح إن لم يتغير الرمز. */
    suspend fun publish(s: Session, emps: JSONArray?): Int = withContext(Dispatchers.Default) {
        val old = Cloud.getDoc(cfg(s), "r_staff", "employees")?.optJSONArray("list") ?: JSONArray()
        var next = 1000
        for (i in 0 until old.length()) next = maxOf(next, old.optJSONObject(i)?.optInt("ref", 0) ?: 0)
        next++
        val out = JSONArray()
        if (emps != null) for (i in 0 until emps.length()) {
            val e = emps.optJSONObject(i) ?: continue
            val code = e.optString("code").trim()
            if (code.isEmpty() || (e.has("active") && !e.optBoolean("active", true))) continue
            val id = e.optString("id")
            var prev: JSONObject? = null
            for (k in 0 until old.length()) { val o = old.optJSONObject(k); if (o != null && o.optString("id") == id) prev = o }
            var salt = prev?.optString("salt") ?: ""
            var hash = prev?.optString("hash") ?: ""
            if (salt.isEmpty() || hash.isEmpty() || pbkdf2(code, salt) != hash) { salt = rnd(8); hash = pbkdf2(code, salt) }
            val row = JSONObject().put("id", id).put("name", e.optString("name")).put("ref", prev?.optInt("ref", 0)?.takeIf { it > 0 } ?: next++)
                .put("salt", salt).put("hash", hash).put("alg", "p50k").put("shiftStart", e.optString("shiftStart")).put("graceMin", e.optInt("graceMin", 0))
            e.optJSONArray("faceDesc")?.let { row.put("faceDesc", it) }
            out.put(row)
        }
        put(s, "r_staff", "employees", JSONObject().put("list", out))
        out.length()
    }

    suspend fun readAttendance(s: Session): List<JSONObject> {
        val a = Cloud.getRows(cfg(s), "r_attendance")
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
    }

    fun qr(text: String): Bitmap {
        val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 512, 512, mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.L, EncodeHintType.MARGIN to 2))
        val bmp = Bitmap.createBitmap(512, 512, Bitmap.Config.ARGB_8888)
        for (x in 0 until 512) for (y in 0 until 512) bmp.setPixel(x, y, if (m.get(x, y)) android.graphics.Color.BLACK else android.graphics.Color.WHITE)
        return bmp
    }
}

@Composable
fun StaffKeyScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var key by remember { mutableStateOf("") }
    var qr by remember { mutableStateOf<Bitmap?>(null) }
    var n by remember { mutableStateOf(0) }
    val ok = session.cloud != null
    LaunchedEffect(Unit) { if (ok) try { n = StaffCloud.keyCount(session) } catch (e: Exception) { } }
    fun run(done: String, f: suspend () -> Unit) {
        scope.launch {
            busy = true; msg = null
            msg = try { f(); true to done } catch (e: Exception) { false to "تعذّر الاتصال بحسابك، حاول بعد قليل" }
            busy = false
            try { n = StaffCloud.keyCount(session) } catch (e: Exception) { }
        }
    }
    val emps = sm?.settingsRaw?.optJSONObject("accounting")?.optJSONArray("employees")
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("مفتاح برنامج التسجيل", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        if (!ok) { Text("هذه الميزة غير متاحة لحسابك حالياً.", color = cs.onSurfaceVariant); return@Column }
        Text("تُدخِل المفتاح مرة واحدة فقط في برنامج «تسجيل الموظفين» على الكمبيوتر (لصقاً أو بمسح رمز QR بكاميرته)، وبعدها يعمل وحده بلا تسجيل دخول. يفتح الحضور فقط ولا يصل إلى فواتيرك أو حساباتك، ويمكنك إيقافه في أي وقت. المفاتيح الفعّالة الآن: $n",
            fontSize = 13.sp, color = cs.onSurfaceVariant)
        Button(enabled = !busy, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp), onClick = {
            run("تم إنشاء المفتاح. اعرض الرمز على كاميرا جهاز التسجيل أو انسخ المفتاح") {
                val k = StaffCloud.createKey(session); key = k
                qr = withContext(Dispatchers.Default) { StaffCloud.qr(k) }
            }
        }) { Text("إنشاء مفتاح") }
        FilledTonalButton(enabled = !busy, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp), onClick = {
            run("تم نشر قائمة الموظفين لبرنامج التسجيل") { StaffCloud.publish(session, emps) }
        }) { Text("نشر قائمة الموظفين للتسجيل") }
        FilledTonalButton(enabled = !busy && n > 0, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp), onClick = {
            run("أُوقفت كل المفاتيح. لن يتصل أي جهاز تسجيل بها بعد الآن") { StaffCloud.revoke(session); key = ""; qr = null }
        }) { Text("إيقاف كل المفاتيح") }
        msg?.let { Text(it.second, color = if (it.first) cs.primary else cs.error, fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
        qr?.let { Image(bitmap = it.asImageBitmap(), contentDescription = null, modifier = Modifier.size(260.dp).clip(RoundedCornerShape(12.dp)).background(Color.White)) }
        if (key.isNotEmpty()) {
            FilledTonalButton(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp), onClick = {
                (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("key", key))
                msg = true to "تم النسخ"
            }) { Text("📋 نسخ المفتاح") }
            Text("لا تعرض هذا المفتاح لأحد غير جهاز التسجيل. لا يظهر مرة أخرى بعد إغلاق هذه الصفحة.", color = cs.error, fontSize = 12.sp)
        }
        Spacer(Modifier.height(24.dp))
    }
}
