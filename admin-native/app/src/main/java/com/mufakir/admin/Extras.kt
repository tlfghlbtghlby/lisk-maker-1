package com.mufakir.admin

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

private fun JSONObject.s(k: String): String = if (isNull(k)) "" else optString(k, "")
private fun JSONArray.list(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }
private fun ms(iso: String): Long = try { Instant.parse(iso).toEpochMilli() } catch (e: Exception) { 0L }
private fun online(iso: String) = System.currentTimeMillis() - ms(iso) < 120000
private fun agoText(iso: String): String {
    val t = ms(iso); if (t == 0L) return "—"
    val m = (System.currentTimeMillis() - t) / 60000
    return when { m < 1 -> "الآن"; m < 60 -> "قبل $m دقيقة"; m < 1440 -> "قبل ${m / 60} ساعة"; else -> "قبل ${m / 1440} يوم" }
}

/** حالة عملية: رسالة نجاح/خطأ وانشغال، وتشغيل آمن للطلبات. */
private class Runner(private val scope: kotlinx.coroutines.CoroutineScope) {
    var msg by mutableStateOf<Pair<Boolean, String>?>(null)
    var busy by mutableStateOf(false)
    fun go(block: suspend () -> String?) {
        if (busy) return
        busy = true; msg = null
        scope.launch {
            try { block()?.let { msg = true to it } } catch (e: ApiError) { msg = false to (e.message ?: "فشل") } catch (e: Exception) { msg = false to (e.message ?: "خطأ") }
            busy = false
        }
    }
}

@Composable
private fun rememberRunner(): Runner { val s = rememberCoroutineScope(); return remember { Runner(s) } }

@Composable
private fun RunnerMsg(r: Runner) {
    if (r.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    r.msg?.let { Text(it.second, color = if (it.first) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error) }
}

/** حدود الأجهزة لكل منصة + قائمة الأجهزة المسجّلة (إصدار التطبيق ودعم نظام التغييرات) مع إنهاء الجلسات. */
@Composable
fun DevicesSection(key: String, c: JSONObject) {
    val uid = c.optString("uid")
    val lim = c.optJSONObject("deviceLimits") ?: JSONObject()
    var a by remember { mutableStateOf(if (lim.has("android")) lim.optInt("android").toString() else "") }
    var w by remember { mutableStateOf(if (lim.has("web")) lim.optInt("web").toString() else "") }
    var wi by remember { mutableStateOf(if (lim.has("windows")) lim.optInt("windows").toString() else "") }
    var sessions by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    val r = rememberRunner()
    val fetch: suspend () -> Unit = {
        sessions = (Api.call(key, "sessions_list") { put("uid", uid) }.optJSONArray("sessions") ?: JSONArray()).list().sortedByDescending { ms(it.s("lastActive")) }
    }
    LaunchedEffect(uid) { r.go { fetch(); null } }
    ToolCard("الأجهزة وحدودها") {
        Text("الحد لكل منصة: فارغ = بلا حد، 0 = ممنوع. يُفرض على الخادم نفسه.", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedTextField(a, { a = it.filter(Char::isDigit) }, label = { Text("أندرويد") }, singleLine = true, modifier = Modifier.weight(1f))
            OutlinedTextField(w, { w = it.filter(Char::isDigit) }, label = { Text("ويب") }, singleLine = true, modifier = Modifier.weight(1f))
            OutlinedTextField(wi, { wi = it.filter(Char::isDigit) }, label = { Text("ويندوز") }, singleLine = true, modifier = Modifier.weight(1f))
        }
        Button(enabled = !r.busy, modifier = Modifier.fillMaxWidth(), onClick = {
            r.go {
                val d = JSONObject()
                if (a.isNotBlank()) d.put("android", a.toInt())
                if (w.isNotBlank()) d.put("web", w.toInt())
                if (wi.isNotBlank()) d.put("windows", wi.toInt())
                Api.call(key, "client_update") { put("uid", uid); put("fields", JSONObject().put("deviceLimits", d)) }
                "حُفظت الحدود ✅"
            }
        }) { Text("حفظ الحدود") }
        RunnerMsg(r)
        Text("الأجهزة المسجّلة (${sessions.count { !it.optBoolean("terminated") }} نشط من ${sessions.size})", fontSize = 13.sp)
        OutlinedButton(enabled = !r.busy, onClick = { r.go { fetch(); null } }, modifier = Modifier.fillMaxWidth()) { Text("تحديث القائمة") }
        sessions.forEach { s ->
            val term = s.optBoolean("terminated")
            val delta = s.optBoolean("supportsDelta")
            Column(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                Text((if (term) "⛔ " else if (online(s.s("lastActive"))) "🟢 " else "⚪ ") + s.s("deviceName").ifEmpty { s.s("id") })
                Text(
                    "${s.s("platform").ifEmpty { "؟" }} · ${s.s("appVersion").ifEmpty { "إصدار قديم" }} · " +
                        (if (delta) "يدعم التغييرات ✅" else "لا يدعم التغييرات ⚠") + " · " + agoText(s.s("lastActive")),
                    fontSize = 11.sp, color = if (delta) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
                )
                if (!term) TextButton(enabled = !r.busy, onClick = {
                    r.go { Api.call(key, "session_terminate") { put("id", s.s("id")) }; fetch(); "أُنهيت الجلسة" }
                }) { Text("إنهاء الجلسة") }
            }
        }
    }
}

/** اختبار سحابة المحل، نسخ بياناته إليها، ونظام التغييرات بالخطوات الآمنة (ترحيل ← تحقق ← تنظيف ← تفعيل). */
@Composable
fun CloudOpsSection(key: String, uid: String, delta: Boolean, enabled: Boolean, onDelta: (Boolean) -> Unit) {
    val r = rememberRunner()
    var info by remember { mutableStateOf("") }
    var extra by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf("") }
    var forceMsg by remember { mutableStateOf("") }
    ToolCard("فحص السحابة ونظام التغييرات") {
        Text("احفظ التعديلات أولاً (رابط السحابة ومفتاحها وتفعيلها) ثم استخدم الأزرار هنا.", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedButton(enabled = !r.busy, modifier = Modifier.fillMaxWidth(), onClick = {
            r.go {
                val j = Api.call(key, "shop_test") { put("uid", uid) }
                info = if (!j.optBoolean("ok")) "❌ " + j.s("message")
                else "✅ متصل · تعديل القاعدة: ${if (j.isNull("schemaVersion")) "—" else j.opt("schemaVersion")} · جاهزة للتغييرات: ${if (j.optBoolean("deltaReady")) "نعم" else "لا (ارفع التعديلات)"}"
                null
            }
        }) { Text("اختبار الاتصال والحالة") }
        OutlinedButton(enabled = !r.busy, modifier = Modifier.fillMaxWidth(), onClick = { confirm = "copy" }) { Text("نسخ بيانات المحل إلى سحابته") }
        HorizontalDivider()
        Text(if (delta) "نظام التغييرات: مفعّل ✅" else "نظام التغييرات: غير مفعّل", fontSize = 13.sp)
        Text("الترتيب: ترحيل ← إن ظهرت صفوف زائدة احذفها وأعد الترحيل ← فعّل فقط بعد «تطابقت الأعداد».", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Button(enabled = !r.busy, modifier = Modifier.fillMaxWidth(), onClick = {
            r.go {
                var off = 0
                var j = JSONObject()
                while (true) {
                    j = Api.call(key, "delta_migrate") { put("uid", uid); put("offset", off) }
                    if (j.optBoolean("partial")) { off = j.optInt("next"); info = j.s("message"); continue }
                    break
                }
                val ex = j.optJSONObject("extra") ?: JSONObject()
                extra = ex.keys().asSequence().any { (ex.optJSONArray(it)?.length() ?: 0) > 0 }
                info = (if (j.optBoolean("ok")) "✅ " else "⚠ ") + j.s("message")
                null
            }
        }) { Text("ترحيل إلى نظام التغييرات") }
        if (extra) Button(enabled = !r.busy, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error), onClick = { confirm = "cleanup" }) { Text("حذف الصفوف الزائدة (بقايا قديمة)") }
        Button(enabled = !r.busy && !delta && enabled, modifier = Modifier.fillMaxWidth(), onClick = {
            r.go {
                val j = Api.call(key, "delta_set") { put("uid", uid); put("on", true) }
                if (j.optBoolean("ok")) { onDelta(true); "فُعِّل نظام التغييرات ✅" } else { info = "❌ " + j.s("message"); null }
            }
        }) { Text("تفعيل نظام التغييرات") }
        OutlinedButton(enabled = !r.busy && delta, modifier = Modifier.fillMaxWidth(), onClick = {
            r.go { Api.call(key, "delta_set") { put("uid", uid); put("on", false) }; onDelta(false); "أُوقف نظام التغييرات" }
        }) { Text("إيقاف نظام التغييرات") }
        if (info.isNotEmpty()) Text(info, fontSize = 13.sp)
        RunnerMsg(r)
    }
    if (confirm.isNotEmpty()) {
        val copy = confirm == "copy"
        val force = confirm == "force"
        // لا يمكن الضغط على «متابعة» إلا بعد 3 ثوانٍ من ظهور النافذة (للانتباه قبل عملية قد تمحو بيانات)
        var left by remember(confirm) { mutableStateOf(3) }
        LaunchedEffect(confirm) { while (left > 0) { kotlinx.coroutines.delay(1000); left-- } }
        AlertDialog(
            onDismissRequest = { confirm = "" },
            title = { Text(if (force) "⚠ تأكيد الكتابة فوق بيانات المحل" else if (copy) "نسخ بيانات المحل" else "حذف الصفوف الزائدة") },
            text = {
                Text(
                    if (force) forceMsg + "\n\nالمتابعة تكتب نسخة السحابة الرئيسية فوق ما في سحابة المحل وقد تمحو مبيعات أحدث. هل أنت متأكد؟"
                    else if (copy) "يُنسخ مستند المحل من السحابة الرئيسية إلى سحابته الخاصة ويُتحقق من التطابق.\n\nتنبيه: إن كان في سحابة المحل بيانات أحدث فستُفحص أولاً وتُطلب منك موافقة إضافية، ولا يعمل الزر أصلاً على محل مفعّل عليه نظام التغييرات."
                    else "تُحذف من سحابة المحل صفوف التغييرات غير الموجودة في الأصل، ثم أعد الترحيل للتحقق.",
                )
            },
            confirmButton = {
                TextButton(enabled = left == 0, onClick = {
                    val mode = confirm
                    confirm = ""
                    r.go {
                        if (mode == "copy" || mode == "force") {
                            val j = Api.call(key, "shop_migrate") { put("uid", uid); if (mode == "force") put("force", true) }
                            if (j.optBoolean("needForce")) { forceMsg = j.s("message"); info = "⚠ " + j.s("message"); confirm = "force" }
                            else info = (if (j.optBoolean("ok")) "✅ " else "❌ ") + j.s("message")
                        } else {
                            val j = Api.call(key, "delta_cleanup") { put("uid", uid) }
                            extra = false; info = (if (j.optBoolean("ok")) "✅ " else "❌ ") + j.s("message")
                        }
                        null
                    }
                }) { Text(if (left > 0) "متابعة ($left)" else "متابعة") }
            },
            dismissButton = { TextButton(onClick = { confirm = "" }) { Text("إلغاء") } },
        )
    }
}

/** نشر إصدار جديد للتطبيق (يظهر للعملاء كتحديث). */
@Composable
fun ReleaseCard(key: String) {
    val r = rememberRunner()
    var ver by remember { mutableStateOf("") }
    var ua by remember { mutableStateOf("") }
    var uw by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        r.go {
            val rel = Api.call(key, "get_release").optJSONObject("release")
            if (rel != null) { ver = rel.s("latest_version"); ua = rel.s("update_url_android"); uw = rel.s("update_url_windows") }
            null
        }
    }
    ToolCard("إصدار التطبيق (تحديث للعملاء)") {
        OutlinedTextField(ver, { ver = it }, label = { Text("رقم الإصدار (2.6.0)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(ua, { ua = it }, label = { Text("رابط تحميل أندرويد (https://)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(uw, { uw = it }, label = { Text("رابط تحميل ويندوز (https://)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظات الإصدار (سطر لكل ملاحظة)") }, minLines = 3, modifier = Modifier.fillMaxWidth())
        RunnerMsg(r)
        Button(enabled = !r.busy, modifier = Modifier.fillMaxWidth(), onClick = {
            r.go {
                val n = JSONArray(notes.lines().map { it.trim() }.filter { it.isNotEmpty() })
                Api.call(key, "set_release") { put("version", ver.trim()); put("urlAndroid", ua.trim()); put("urlWindows", uw.trim()); put("notes", n) }
                "نُشر الإصدار ${ver.trim()} ✅"
            }
        }) { Text("نشر الإصدار") }
    }
}

/** إرسال إشعار لكل العملاء (يظهر في جرس البرنامج). */
@Composable
fun AnnounceCard(key: String) {
    val r = rememberRunner()
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    var items by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var delId by remember { mutableStateOf("") }
    val reload: suspend () -> Unit = { items = Api.call(key, "list", "announce-admin").optJSONArray("items")?.list() ?: emptyList() }
    LaunchedEffect(Unit) { r.go { reload(); null } }
    ToolCard("إشعارات للعملاء") {
        OutlinedTextField(title, { title = it.take(80) }, label = { Text("عنوان الإشعار") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(body, { body = it.take(600) }, label = { Text("النص (اختياري)") }, minLines = 3, modifier = Modifier.fillMaxWidth())
        RunnerMsg(r)
        Button(enabled = !r.busy && title.isNotBlank(), modifier = Modifier.fillMaxWidth(), onClick = {
            r.go {
                Api.call(key, "send", "announce-admin") { put("title", title.trim()); put("body", body.trim()) }
                title = ""; body = ""; reload()
                "أُرسل الإشعار لكل العملاء ✅"
            }
        }) { Text("إرسال لكل العملاء") }
        items.forEach { it0 ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(it0.s("title"), fontWeight = androidx.compose.ui.text.font.FontWeight.Bold, fontSize = 13.sp)
                    Text(agoText(it0.s("at")), fontSize = 11.sp)
                }
                TextButton(onClick = { delId = it0.s("id") }) { Text("حذف") }
            }
        }
    }
    if (delId.isNotEmpty()) {
        AlertDialog(
            onDismissRequest = { delId = "" },
            title = { Text("حذف الإشعار؟") },
            text = { Text("سيختفي من جرس كل العملاء ولا يمكن التراجع.") },
            confirmButton = { TextButton(onClick = { val id = delId; delId = ""; r.go { Api.call(key, "delete", "announce-admin") { put("id", id) }; reload(); "حُذف" } }) { Text("حذف") } },
            dismissButton = { TextButton(onClick = { delId = "" }) { Text("إلغاء") } },
        )
    }
}
