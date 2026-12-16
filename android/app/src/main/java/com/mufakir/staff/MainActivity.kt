package com.mufakir.staff

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** حالة التطبيق والمنطق: ربط المفتاح، مزامنة الموظفين بالأحداث (لا استطلاع دقيقي)، التسجيل بالرمز، وطابور الإرسال. */
class Model(val store: Store) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    var linked by mutableStateOf(store.linked())
    var busy by mutableStateOf(false)
    var msg by mutableStateOf<String?>(null)
    var msgOk by mutableStateOf(true)
    var token by mutableStateOf(0)
    var empCount by mutableStateOf(store.emps().size)
    var pendingCount by mutableStateOf(store.pending().length())
    private var lastSync = 0L
    private var fails = 0
    private var lockUntil = 0L
    private var pinFails = 0
    private var pinLock = 0L
    private val flushLock = Mutex()

    fun say(t: String, ok: Boolean) { msg = t; msgOk = ok; token++ }

    private fun unlinkNow(why: String) {
        store.unlink(); linked = false; empCount = 0; pendingCount = 0; say(why, false)
    }

    /** يربط الجهاز بالمفتاح؛ يعيد نص الخطأ أو null عند النجاح. */
    suspend fun link(raw: String, pin: String): String? {
        val k = Api.parse(raw) ?: return "المفتاح غير صحيح، انسخه كاملاً"
        if (pin.length < 4) return "رمز المدير 4 أرقام على الأقل"
        val r = Api.call(k, "ping")
        if (!r.optBoolean("ok")) return when (r.optString("error")) {
            "offline" -> "تأكد من اتصال الإنترنت ثم أعد المحاولة"
            "denied" -> "المفتاح غير صالح أو أُوقف"
            "no_gateway" -> "حسابك غير جاهز لهذه الميزة بعد، تواصل مع الدعم"
            else -> "تعذّر الربط، حاول لاحقاً"
        }
        if (!store.saveKey(raw.trim())) return "تعذّر حفظ المفتاح بأمان على هذا الجهاز"
        store.setPin(pin)
        linked = true
        sync(true)
        return null
    }

    /** يحدّث قائمة الموظفين؛ بلا force لا يتكرر قبل 30 ثانية. الرد «لم تتغير» صغير جداً. */
    suspend fun sync(force: Boolean) {
        val k = store.loadKey() ?: return
        val now = System.currentTimeMillis()
        if (!force && now - lastSync < 30000) return
        lastSync = now
        val r = Api.call(k, "employees", JSONObject().put("since", store.empAt()))
        if (r.optString("error") == "denied") { unlinkNow("أُوقف ربط هذا الجهاز، اطلب مفتاحاً جديداً من صاحب المحل"); return }
        if (!r.optBoolean("ok") || r.optBoolean("same")) return
        val l = r.optJSONArray("list") ?: return
        if (l.length() == 0) return // لا نمسح القائمة المحلية بسبب رد فارغ
        store.saveEmps(l, r.optString("at"))
        empCount = store.emps().size
    }

    suspend fun flush() {
        flushLock.withLock {
            val k = store.loadKey() ?: return@withLock
            val src = store.pending()
            val keep = JSONArray()
            var stop = false
            for (i in 0 until src.length()) {
                val p = src.getJSONObject(i)
                if (stop) { keep.put(p); continue }
                val r = Api.call(k, "punch", p)
                val e = r.optString("error")
                if (r.optBoolean("ok") || e == "bad_request") continue // نجحت، أو رُفضت نهائياً (موظف محذوف أو تاريخ قديم جداً)
                if (e == "denied") { unlinkNow("أُوقف ربط هذا الجهاز، اطلب مفتاحاً جديداً من صاحب المحل"); return@withLock }
                keep.put(p)
                if (e == "offline") stop = true
            }
            store.savePending(keep)
            pendingCount = keep.length()
        }
    }

    fun resumed() { if (linked) scope.launch { sync(false); if (pendingCount > 0) flush() } }

    suspend fun punch(code: String) {
        val now = System.currentTimeMillis()
        if (now < lockUntil) { say("محاولات خاطئة كثيرة، انتظر قليلاً", false); return }
        if (code.isEmpty() || busy) return
        busy = true
        try {
            val hit = coroutineScope {
                store.emps().map { e -> async(Dispatchers.Default) { if (e.hash.isNotEmpty() && runCatching { Api.pbkdf2(code, e.salt) }.getOrNull() == e.hash) e else null } }
                    .awaitAll().firstOrNull { it != null }
            }
            if (hit == null) {
                fails++
                if (fails >= 5) { lockUntil = now + 60000; fails = 0 }
                say("رمز غير صحيح", false)
                if (linked) sync(false) // رمز لموظف جديد؟ تُحدَّث القائمة (لا أكثر من مرة كل 30 ثانية)
                return
            }
            fails = 0
            val cal = Calendar.getInstance().apply { timeInMillis = now }
            val date = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(now))
            val hm = SimpleDateFormat("HH:mm", Locale.US).format(Date(now))
            val t = store.today(date)
            val map = t.getJSONObject("map")
            val rec = map.optJSONObject(hit.id) ?: JSONObject()
            if (now - rec.optLong("last", 0) < 60000) { say("${hit.name}: سُجّل مسبقاً قبل قليل", true); return }
            val hasIn = rec.optString("in").isNotEmpty()
            if (hasIn && rec.optString("out").isNotEmpty()) { say("${hit.name}: سجّلت الحضور والانصراف اليوم مسبقاً", false); return }
            val kind = if (hasIn) "out" else "in"
            var late = 0
            val sp = hit.shiftStart.split(":")
            if (kind == "in" && sp.size == 2) {
                val a = sp[0].toIntOrNull(); val b = sp[1].toIntOrNull()
                if (a != null && b != null) late = maxOf(0, cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE) - (a * 60 + b) - hit.graceMin)
            }
            rec.put(if (kind == "in") "in" else "out", hm).put("last", now)
            map.put(hit.id, rec)
            store.saveToday(t)
            val q = store.pending()
            q.put(JSONObject().put("empId", hit.id).put("date", date).put("time", hm).put("kind", kind).put("late", late))
            store.savePending(q)
            pendingCount = q.length()
            say(if (kind == "in") "أهلاً ${hit.name} — تم تسجيل الحضور $hm" + (if (late > 0) " (تأخير $late د)" else "") else "إلى اللقاء ${hit.name} — تم تسجيل الانصراف $hm", true)
            scope.launch { flush() }
        } finally { busy = false }
    }

    /** رمز المدير: يعيد true إن صحّ، مع إيقاف مؤقت بعد 5 محاولات خاطئة. */
    fun checkPin(pin: String): Boolean {
        val now = System.currentTimeMillis()
        if (now < pinLock) return false
        val ok = store.checkPin(pin)
        if (ok) pinFails = 0 else if (++pinFails >= 5) { pinLock = now + 60000; pinFails = 0 }
        return ok
    }
    fun unlink() { unlinkNow("تم فك ربط هذا الجهاز") }
}

class MainActivity : ComponentActivity() {
    private lateinit var model: Model
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        model = Model(Store(applicationContext))
        setContent {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                MaterialTheme { Surface(Modifier.fillMaxSize()) { if (model.linked) PunchScreen(model) else SetupScreen(model) } }
            }
        }
    }
    override fun onResume() { super.onResume(); if (::model.isInitialized) model.resumed() }
}

@Composable
fun SetupScreen(m: Model) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var key by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("تسجيل الموظفين", fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Text("لربط هذا الجهاز: أنشئ مفتاحاً من برنامجك الرئيسي (صفحة سجل الحضور)، ثم الصقه هنا أو امسح رمزه. تفعل هذا مرة واحدة فقط.", fontSize = 14.sp)
        OutlinedTextField(key, { key = it }, label = { Text("مفتاح الربط") }, minLines = 3, modifier = Modifier.fillMaxWidth())
        OutlinedButton(onClick = {
            try {
                val opts = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
                GmsBarcodeScanning.getClient(ctx, opts).startScan()
                    .addOnSuccessListener { b -> key = b.rawValue ?: key }
                    .addOnFailureListener { err = "تعذّر المسح، الصق المفتاح يدوياً" }
            } catch (e: Exception) { err = "تعذّر تشغيل الماسح، الصق المفتاح يدوياً" }
        }, modifier = Modifier.fillMaxWidth()) { Text("مسح رمز QR") }
        OutlinedTextField(pin, { pin = it.filter { c -> c.isDigit() }.take(8) }, label = { Text("رمز المدير (4 أرقام على الأقل) لفك الربط لاحقاً") },
            singleLine = true, visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword), modifier = Modifier.fillMaxWidth())
        if (err != null) Text(err!!, color = Color(0xFFB00020), fontSize = 14.sp)
        m.msg?.let { Text(it, color = if (m.msgOk) Color(0xFF0B7A4B) else Color(0xFFB00020), fontSize = 14.sp) }
        Button(enabled = !busy && key.isNotBlank(), onClick = {
            busy = true; err = null
            scope.launch { err = m.link(key, pin); busy = false }
        }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text(if (busy) "جارٍ الربط…" else "ربط الجهاز", fontSize = 18.sp) }
    }
}

@Composable
fun PunchScreen(m: Model) {
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf("") }
    var dlg by remember { mutableStateOf(0) } // 0 لا شيء، 1 رمز المدير، 2 قائمة المدير
    var pin by remember { mutableStateOf("") }
    var pinErr by remember { mutableStateOf(false) }
    val view = LocalView.current
    DisposableEffect(Unit) { view.keepScreenOn = true; onDispose { view.keepScreenOn = false } }
    LaunchedEffect(Unit) {
        launch { while (true) { delay(3_600_000); m.sync(true) } }   // تحديث القائمة كل ساعة
        while (true) { delay(60_000); if (m.pendingCount > 0) m.flush() } // إعادة إرسال المعلّق فقط عند وجوده
    }
    LaunchedEffect(m.token) { if (m.msg != null) { delay(4000); m.msg = null } }

    Column(Modifier.fillMaxSize().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("تسجيل الموظفين", fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = { pin = ""; pinErr = false; dlg = 1 }) { Text("⚙ المدير") }
        }
        Spacer(Modifier.height(8.dp))
        Text(if (code.isEmpty()) "أدخل رمزك" else "•".repeat(code.length), fontSize = 36.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp))
        Box(Modifier.fillMaxWidth().height(64.dp), contentAlignment = Alignment.Center) {
            val t = m.msg
            if (t != null) Text(t, color = if (m.msgOk) Color(0xFF0B7A4B) else Color(0xFFB00020), fontSize = 18.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            else if (m.busy) Text("جارٍ التحقق…", fontSize = 16.sp)
        }
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            val rows = listOf(listOf("1", "2", "3"), listOf("4", "5", "6"), listOf("7", "8", "9"), listOf("⌫", "0", "✓"))
            Column(Modifier.fillMaxWidth().weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                for (r in rows) Row(Modifier.fillMaxWidth().weight(1f), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (k in r) Button(onClick = {
                        when (k) {
                            "⌫" -> code = code.dropLast(1)
                            "✓" -> { val c = code; code = ""; scope.launch { m.punch(c) } }
                            else -> if (code.length < 12) code += k
                        }
                    }, modifier = Modifier.weight(1f).fillMaxSize()) { Text(k, fontSize = 28.sp) }
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text("عدد الموظفين: ${m.empCount}" + (if (m.pendingCount > 0) " — بانتظار الإرسال: ${m.pendingCount}" else ""), fontSize = 12.sp)
    }

    if (dlg == 1) AlertDialog(
        onDismissRequest = { dlg = 0 },
        title = { Text("رمز المدير") },
        text = {
            Column {
                OutlinedTextField(pin, { pin = it.filter { c -> c.isDigit() }.take(8); pinErr = false }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword))
                if (pinErr) Text("الرمز غير صحيح", color = Color(0xFFB00020), fontSize = 13.sp)
            }
        },
        confirmButton = { TextButton(onClick = { if (m.checkPin(pin)) dlg = 2 else pinErr = true }) { Text("دخول") } },
        dismissButton = { TextButton(onClick = { dlg = 0 }) { Text("إلغاء") } },
    )
    if (dlg == 2) AlertDialog(
        onDismissRequest = { dlg = 0 },
        title = { Text("إعدادات المدير") },
        text = { Text("الموظفون: ${m.empCount}\nبانتظار الإرسال: ${m.pendingCount}") },
        confirmButton = { TextButton(onClick = { dlg = 0; scope.launch { m.sync(true); m.flush() } }) { Text("مزامنة الآن") } },
        dismissButton = { TextButton(onClick = { dlg = 0; m.unlink() }) { Text("فك ربط الجهاز", color = Color(0xFFB00020)) } },
    )
}
