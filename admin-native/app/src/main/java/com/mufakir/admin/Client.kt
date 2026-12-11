package com.mufakir.admin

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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccessTime
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONObject

private data class Win(val from: Long?, val to: Long?)

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(title, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary, fontSize = 15.sp)
        content()
    }
}

@Composable
fun ClientScreen(key: String, c: JSONObject, onBack: () -> Unit, onChanged: () -> Unit) {
    val uid = c.optString("uid")
    val scope = rememberCoroutineScope()
    var msg by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var busy by remember { mutableStateOf(false) }

    var name by remember { mutableStateOf(c.optString("displayName")) }
    var store by remember { mutableStateOf(c.optString("storeName")) }
    var phone by remember { mutableStateOf(c.optString("phone")) }
    var active by remember { mutableStateOf(!c.has("isActive") || c.optBoolean("isActive", true)) }
    var permanent by remember { mutableStateOf(c.optBoolean("isPermanent", false)) }
    var expiry by remember { mutableStateOf(Dates.show(Dates.parseIso(c.optString("trialExpiresAt", "")))) }
    var newPass by remember { mutableStateOf("") }

    val flags = remember { mutableStateMapOf<String, Boolean>().also { m -> FEATURES.forEach { m[it.key] = c.featureOn(it) } } }
    val timers = remember {
        mutableStateMapOf<String, Win>().also { m ->
            val t = c.optJSONObject("featureTimers")
            if (t != null) FEATURES.forEach { f ->
                val w = t.optJSONObject(f.key)
                if (w != null) {
                    val a = Dates.parseIso(w.optString("from", "")).takeIf { it > 0 }
                    val b = Dates.parseIso(w.optString("to", "")).takeIf { it > 0 }
                    if (a != null || b != null) m[f.key] = Win(a, b)
                }
            }
        }
    }
    var timerFor by remember { mutableStateOf<Feat?>(null) }

    val cloud0 = c.optJSONObject("cloud")
    var cUrl by remember { mutableStateOf(cloud0?.optString("url") ?: "") }
    var cKey by remember { mutableStateOf(cloud0?.optString("anonKey") ?: "") }
    var cOn by remember { mutableStateOf(cloud0?.optBoolean("enabled", false) ?: false) }
    var cDelta by remember { mutableStateOf(if (cloud0 != null) cloud0.optBoolean("delta", false) else c.optBoolean("deltaPlanned", true)) }
    var token by remember { mutableStateOf("") }
    var sbEmail by remember { mutableStateOf("") }
    var playEmail by remember { mutableStateOf("") }
    var sbPass by remember { mutableStateOf("") }
    var r2Account by remember { mutableStateOf("") }
    var r2KeyId by remember { mutableStateOf("") }
    var r2Secret by remember { mutableStateOf("") }
    var r2Bucket by remember { mutableStateOf("") }
    var r2Public by remember { mutableStateOf("") }
    var r2HasSecret by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    // الرمز وحسابات المحل المحفوظة على الخادم
    LaunchedEffect(uid) {
        try { token = Api.call(key, "get_token") { put("uid", uid) }.optString("accessToken") } catch (e: ApiError) { }
        try {
            val r = Api.call(key, "get_creds") { put("uid", uid) }
            sbEmail = r.optString("supabaseEmail"); playEmail = r.optString("playEmail"); sbPass = r.optString("supabasePassword")
        } catch (e: ApiError) { }
        try {
            val r = Api.call(key, "r2_get") { put("uid", uid) }
            r2Account = r.optString("accountId"); r2KeyId = r.optString("accessKeyId"); r2Bucket = r.optString("bucket"); r2Public = r.optString("publicBase"); r2HasSecret = r.optBoolean("hasSecret")
        } catch (e: ApiError) { }
    }

    fun run(block: suspend () -> String) {
        busy = true; msg = null
        scope.launch {
            try { msg = true to block() } catch (e: ApiError) { msg = false to (e.message ?: "فشل") }
            busy = false
        }
    }

    fun extend(days: Int) {
        val base = Dates.parseLocal(expiry) ?: 0L
        val start = maxOf(base, System.currentTimeMillis())
        expiry = Dates.show(start + days * 86400000L); permanent = false
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, null) }
            Column {
                Text(c.optString("storeName").ifEmpty { c.optString("displayName") }, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text("@" + c.optString("username"), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        msg?.let { Text(it.second, color = if (it.first) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error, modifier = Modifier.padding(vertical = 6.dp)) }

        Section("المعلومات") {
            OutlinedTextField(store, { store = it }, label = { Text("اسم المتجر") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(name, { name = it }, label = { Text("اسم صاحب الحساب") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(phone, { phone = it }, label = { Text("الهاتف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            SecretField(newPass, { newPass = it }, "كلمة مرور جديدة (اتركها فارغة لعدم التغيير)")
        }

        Section("الاشتراك") {
            Row(verticalAlignment = Alignment.CenterVertically) { Text("الحساب فعّال", Modifier.weight(1f)); Switch(active, { active = it }) }
            Row(verticalAlignment = Alignment.CenterVertically) { Text("اشتراك دائم (مدى الحياة)", Modifier.weight(1f)); Switch(permanent, { permanent = it }) }
            if (!permanent) {
                OutlinedTextField(expiry, { expiry = it }, label = { Text("ينتهي في (yyyy-MM-dd HH:mm)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(1 to "+يوم", 7 to "+7", 30 to "+30", 365 to "+سنة").forEach { (d, l) ->
                        OutlinedButton(onClick = { extend(d) }, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp)) { Text(l, fontSize = 12.sp) }
                    }
                }
            }
        }

        Section("الميزات (الساعة لتحديد مدة التفعيل)") {
            FEATURES.forEach { f ->
                val w = timers[f.key]
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(f.label)
                        if (w != null) Text(
                            "من " + (w.from?.let { Dates.show(it) } ?: "الآن") + " إلى " + (w.to?.let { Dates.show(it) } ?: "دون نهاية"),
                            fontSize = 11.sp, color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    IconButton(onClick = { timerFor = f }) {
                        Icon(Icons.Filled.AccessTime, "مدة", tint = if (w != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Switch(flags[f.key] == true, { flags[f.key] = it })
                }
            }
        }

        Button(
            enabled = !busy,
            modifier = Modifier.fillMaxWidth(),
            onClick = {
                val exp: Long? = if (permanent) null else if (expiry.isBlank()) null else Dates.parseLocal(expiry)
                if (!permanent && expiry.isNotBlank() && exp == null) { msg = false to "صيغة تاريخ الانتهاء غير صحيحة."; return@Button }
                for ((k, w) in timers) if (w.from != null && w.to != null && w.to <= w.from) { msg = false to "مدة غير صالحة في أحد الميزات ($k)."; return@Button }
                run {
                    val fields = JSONObject()
                        .put("displayName", name.trim()).put("storeName", store.trim()).put("phone", phone.trim())
                        .put("isActive", active).put("isPermanent", permanent)
                        .put("trialExpiresAt", if (exp != null) Dates.toIso(exp) else JSONObject.NULL)
                    FEATURES.forEach { fields.put(it.key, flags[it.key] == true) }
                    val tj = JSONObject()
                    timers.forEach { (k, w) ->
                        val o = JSONObject()
                        w.from?.let { o.put("from", Dates.toIso(it)) }
                        w.to?.let { o.put("to", Dates.toIso(it)) }
                        tj.put(k, o)
                    }
                    fields.put("featureTimers", tj)
                    if (cUrl.isNotBlank()) fields.put("cloud", JSONObject().put("url", cUrl.trim().trimEnd('/')).put("anonKey", cKey.trim()).put("enabled", cOn).put("delta", if (cloud0 == null) false else cDelta))
                    else if (cloud0 != null) fields.put("cloud", JSONObject.NULL)
                    Api.call(key, "client_update") {
                        put("uid", uid); put("fields", fields)
                        if (newPass.isNotEmpty()) put("newPassword", newPass)
                    }
                    if (token.isNotBlank()) Api.call(key, "save_token") { put("uid", uid); put("accessToken", token.trim()) }
                    var deltaNote = ""
                    // حساب جديد بلا سحابة سابقة: نظام التغييرات يُفعَّل بعد التأكد من جاهزية قاعدة المحل (رفع التعديلات ثم فحصها)
                    if (cloud0 == null && cUrl.isNotBlank() && cDelta && cOn) {
                        if (token.isBlank()) deltaNote = " — حُفظت السحابة بدون نظام التغييرات: أدخل الرمز وأعد الحفظ ليُفعَّل."
                        else {
                            try { Api.call(key, "apply") { put("uid", uid) } } catch (e: ApiError) { }
                            val t = Api.call(key, "shop_test") { put("uid", uid) }
                            if (t.optBoolean("ok") && t.optBoolean("deltaReady")) {
                                fields.put("cloud", JSONObject().put("url", cUrl.trim().trimEnd('/')).put("anonKey", cKey.trim()).put("enabled", cOn).put("delta", true))
                                Api.call(key, "client_update") { put("uid", uid); put("fields", fields) }
                                deltaNote = " — نظام التغييرات مفعّل ✅"
                            } else deltaNote = " — قاعدة المحل ليست جاهزة لنظام التغييرات بعد (لم يُفعَّل)."
                        }
                    }
                    newPass = ""
                    onChanged()
                    "تم الحفظ ✅" + deltaNote
                }
            },
        ) { Text(if (busy) "جارٍ الحفظ…" else "حفظ التعديلات") }

        Section("سحابة المحل") {
            OutlinedTextField(cUrl, { cUrl = it }, label = { Text("رابط السحابة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(cKey, { cKey = it }, label = { Text("مفتاح السحابة (anon)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            SecretField(token, { token = it }, "رمز السحابة (Access Token)")
            Row(verticalAlignment = Alignment.CenterVertically) { Text("السحابة مفعّلة", Modifier.weight(1f)); Switch(cOn, { cOn = it }) }
            if (cloud0 == null) Row(verticalAlignment = Alignment.CenterVertically) { Text("نظام التغييرات (مُوصى به للحسابات الجديدة)", Modifier.weight(1f)); Switch(cDelta, { cDelta = it }) }
            Text("احفظ التعديلات أولاً ليُحفظ الرابط، ثم يُتحقق من الرمز ويُحفظ على الخادم.", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedButton(enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                run {
                    val r = Api.call(key, "apply") { put("uid", uid) }
                    r.optString("message").ifEmpty { "تم" }
                }
            }) { Text("رفع تعديلات هيكل السحابة لهذا المحل") }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(enabled = !busy && token.trim().length >= 20, modifier = Modifier.weight(1f), onClick = {
                    run { Api.call(key, "save_token") { put("uid", uid); put("accessToken", token.trim()) }; "حُفظ الرمز بعد التحقق منه ✅" }
                }) { Text("حفظ الرمز") }
                OutlinedButton(enabled = !busy, modifier = Modifier.weight(1f), onClick = {
                    run {
                        // يختبر الرمز المحفوظ على الخادم فعلياً بالاتصال بمشروع المحل (احفظ الرمز أولاً)
                        val sh = Api.call(key, "status") { put("uid", uid) }.optJSONArray("shops")?.optJSONObject(0)
                        when {
                            sh == null -> "لا يوجد رمز محفوظ لهذا المحل. اضغط «حفظ الرمز» أولاً."
                            sh.optString("error").isNotEmpty() -> throw ApiError("❌ الرمز لا يعمل: " + sh.optString("error"))
                            else -> "الرمز المحفوظ يعمل ✅"
                        }
                    }
                }) { Text("اختبار الرمز") }
            }
            OutlinedButton(enabled = !busy && token.isNotBlank(), modifier = Modifier.fillMaxWidth(), onClick = {
                run { Api.call(key, "delete_token") { put("uid", uid) }; token = ""; "حُذف رمز الوصول." }
            }) { Text("حذف الرمز المحفوظ") }
        }

        if (cUrl.isNotBlank()) CloudOpsSection(key, uid, cDelta, cOn, onDelta = { cDelta = it; onChanged() })
        DevicesSection(key, c)

        Section("حسابات المحل المحفوظة") {
            OutlinedTextField(sbEmail, { sbEmail = it }, label = { Text("إيميل حساب Supabase") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(playEmail, { playEmail = it }, label = { Text("إيميل Google Play (الرمز)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            SecretField(sbPass, { sbPass = it }, "كلمة مرور حساب Supabase")
            Text("تُحفظ في جدول مقفل على الخادم، وكلمة المرور تُخزَّن كنص ظاهر هناك.", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedButton(enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                run {
                    Api.call(key, "save_creds") { put("uid", uid); put("supabaseEmail", sbEmail.trim()); put("playEmail", playEmail.trim()); put("supabasePassword", sbPass) }
                    "تم حفظ الحسابات ✅"
                }
            }) { Text("حفظ الحسابات") }
        }

        Section("صور القارئ: Cloudflare R2 الخاص بالمحل") {
            Text(if (r2HasSecret) "مربوط ✅ — الصور تُرفع إلى حساب Cloudflare الخاص بالمحل وتظهر تلقائياً." else "غير مربوط — الصور تبقى في سحابة المحل وتنزل بالضغط على ⬇.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedTextField(r2Account, { r2Account = it }, label = { Text("رقم الحساب (Account ID)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(r2KeyId, { r2KeyId = it }, label = { Text("Access Key ID") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            SecretField(r2Secret, { r2Secret = it }, if (r2HasSecret) "Secret Access Key (اتركه فارغاً للإبقاء على المحفوظ)" else "Secret Access Key")
            OutlinedTextField(r2Bucket, { r2Bucket = it }, label = { Text("اسم الحاوية (Bucket)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(r2Public, { r2Public = it }, label = { Text("الرابط العام (https://pub-….r2.dev)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Text("في Cloudflare: فعّل الوصول العام للحاوية، وأضف CORS يسمح بـ PUT من التطبيق. المفتاح السري يُخزَّن مشفّراً ولا يُعرض بعد الحفظ.", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(enabled = !busy, modifier = Modifier.weight(1f), onClick = {
                    run {
                        Api.call(key, "r2_save") { put("uid", uid); put("accountId", r2Account.trim()); put("accessKeyId", r2KeyId.trim()); put("secretAccessKey", r2Secret.trim()); put("bucket", r2Bucket.trim()); put("publicBase", r2Public.trim()) }
                        r2HasSecret = true; r2Secret = ""
                        "حُفظ وفُعِّل Cloudflare لهذا المحل ✅"
                    }
                }) { Text("حفظ وتفعيل") }
                OutlinedButton(enabled = !busy && r2HasSecret, modifier = Modifier.weight(1f), onClick = {
                    run { Api.call(key, "r2_delete") { put("uid", uid) }; r2HasSecret = false; r2Secret = ""; "فُصل Cloudflare، وعادت الصور لسحابة المحل." }
                }) { Text("فصل") }
            }
        }

        Spacer(Modifier.height(12.dp))
        OutlinedButton(onClick = { confirmDelete = true }, modifier = Modifier.fillMaxWidth()) { Text("حذف الحساب نهائياً", color = MaterialTheme.colorScheme.error) }
        Spacer(Modifier.height(32.dp))
    }

    timerFor?.let { f ->
        TimerDialog(f, timers[f.key], onClose = { timerFor = null }, onApply = { w -> if (w == null) timers.remove(f.key) else timers[f.key] = w; timerFor = null })
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("حذف الحساب؟") },
            text = { Text("سيُحذف حساب ${c.optString("username")} ووثيقة متجره ورمزه المحفوظ. لا يمكن التراجع.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    run { Api.call(key, "client_delete") { put("uid", uid) }; onChanged(); onBack(); "حُذف" }
                }) { Text("حذف", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("إلغاء") } },
        )
    }
}

@Composable
private fun TimerDialog(f: Feat, cur: Win?, onClose: () -> Unit, onApply: (Win?) -> Unit) {
    var from by remember { mutableStateOf(cur?.from?.let { Dates.show(it) } ?: "") }
    var to by remember { mutableStateOf(cur?.to?.let { Dates.show(it) } ?: "") }
    var err by remember { mutableStateOf<String?>(null) }
    fun preset(days: Int) {
        val now = System.currentTimeMillis()
        from = Dates.show(now); to = Dates.show(now + days * 86400000L)
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("مدة تفعيل: ${f.label}") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(onClick = { preset(1) }, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp)) { Text("يوم", fontSize = 12.sp) }
                    OutlinedButton(onClick = { preset(2) }, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp)) { Text("يومين", fontSize = 12.sp) }
                    OutlinedButton(onClick = { preset(365) }, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp)) { Text("سنة", fontSize = 12.sp) }
                    OutlinedButton(onClick = { from = ""; to = "" }, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp)) { Text("مدى الحياة", fontSize = 12.sp) }
                }
                OutlinedTextField(from, { from = it; err = null }, label = { Text("من (yyyy-MM-dd HH:mm)") }, singleLine = true)
                OutlinedTextField(to, { to = it; err = null }, label = { Text("إلى (yyyy-MM-dd HH:mm)") }, singleLine = true)
                Text("بلا تاريخ = مدى الحياة إلى حين الإيقاف.", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                err?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp) }
            }
        },
        confirmButton = {
            Button(onClick = {
                val a = if (from.isBlank()) null else Dates.parseLocal(from)
                val b = if (to.isBlank()) null else Dates.parseLocal(to)
                if ((from.isNotBlank() && a == null) || (to.isNotBlank() && b == null)) { err = "صيغة التاريخ غير صحيحة."; return@Button }
                if (a != null && b != null && b <= a) { err = "النهاية يجب أن تكون بعد البداية."; return@Button }
                onApply(if (a == null && b == null) null else Win(a, b))
            }) { Text("تطبيق") }
        },
        dismissButton = { TextButton(onClick = onClose) { Text("إلغاء") } },
    )
}
