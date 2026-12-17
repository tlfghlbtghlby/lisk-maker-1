package com.mufakir.admin

import androidx.compose.foundation.clickable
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
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable
fun ToolsScreen(key: String, onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, null) }
            Text("أدوات الإدارة", fontSize = 18.sp, fontWeight = FontWeight.Bold)
        }
        AlertsCard(key)
        CloudPushCard(key)
        ArchiveApprovalsCard(key)
        AiLimitsCard(key)
        ReleaseCard(key)
        AnnounceCard(key)
    }
}

@Composable
internal fun ToolCard(title: String, content: @Composable () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(14.dp),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = MaterialTheme.colorScheme.primary)
            content()
        }
    }
}

/** طلبات المحلات لزيادة مدة بقاء السجلات في سحابتها (من 3 إلى 6/9/12 شهراً): تُفعَّل عند الموافقة فقط. */
@Composable
private fun ArchiveApprovalsCard(key: String) {
    var items by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var msg by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var tick by remember { mutableStateOf(0) }
    val scope = rememberCoroutineScope()
    fun lab(m: Int) = if (m == 12) "سنة" else "$m أشهر"

    LaunchedEffect(tick) {
        try {
            val r = Api.call(key, "list", "archive-policy")
            val a = r.optJSONArray("items")
            items = if (a == null) emptyList() else (0 until a.length()).map { a.getJSONObject(it) }
        } catch (e: ApiError) { msg = e.message }
    }

    ToolCard("🗄 طلبات مدة الاحتفاظ بالسجلات") {
        Text("المدة الافتراضية 3 أشهر. أي محل يطلب زيادتها يظهر هنا، ولا تتغير عنده إلا بموافقتك.", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (items.isEmpty()) Text("لا توجد طلبات الآن.", fontSize = 13.sp)
        items.forEach { it ->
            val p = it.optJSONObject("pending")
            val to = p?.optInt("months") ?: 0
            val uid = it.optString("uid")
            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text((it.optString("name").ifEmpty { uid }) + ": من " + lab(it.optInt("months", 3)) + " إلى " + lab(to), fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(enabled = !busy, modifier = Modifier.weight(1f), onClick = {
                        busy = true; msg = null
                        scope.launch {
                            try { Api.call(key, "decide", "archive-policy") { put("uid", uid); put("approve", true) }; msg = "تمت الموافقة ✅"; tick++ } catch (e: ApiError) { msg = e.message }
                            busy = false
                        }
                    }) { Text("موافقة") }
                    OutlinedButton(enabled = !busy, modifier = Modifier.weight(1f), onClick = {
                        busy = true; msg = null
                        scope.launch {
                            try { Api.call(key, "decide", "archive-policy") { put("uid", uid); put("approve", false) }; msg = "تم الرفض"; tick++ } catch (e: ApiError) { msg = e.message }
                            busy = false
                        }
                    }) { Text("رفض") }
                }
            }
        }
        OutlinedButton(enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = { tick++ }) { Text("تحديث") }
        if (msg != null) Text(msg!!, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** رفع تعديلات هيكل القاعدة إلى سحابات كل المحلات بضغطة واحدة (فحص / رفع). */
@Composable
private fun CloudPushCard(key: String) {
    var busy by remember { mutableStateOf(false) }
    var head by remember { mutableStateOf<String?>(null) }
    var ok by remember { mutableStateOf(true) }
    var lines by remember { mutableStateOf<List<String>>(emptyList()) }
    val scope = rememberCoroutineScope()

    fun run(action: String) {
        busy = true; head = null; lines = emptyList()
        scope.launch {
            // دفعات من 20 محلاً: لا ينقطع الطلب مهما كثرت المحلات
            val acc = ArrayList<String>()
            var offset = 0; var total = 0; var changed = 0; var failed = 0; var latest: Any? = null
            try {
                while (true) {
                    val r = Api.call(key, action) { put("offset", offset); put("limit", 20) }
                    total = r.optInt("total", total); latest = r.opt("latest")
                    if (action == "status") {
                        val a = r.optJSONArray("shops")
                        for (n in 0 until (a?.length() ?: 0)) {
                            val s = a!!.optJSONObject(n) ?: continue
                            val er = s.optString("error"); val pend = s.optInt("pending", 0)
                            if (er.isNotEmpty()) failed++
                            acc.add(s.optString("store") + ": " + when {
                                er.isNotEmpty() -> "تعذر الفحص — $er"
                                pend > 0 -> "ينقصه $pend تعديل (إصداره ${s.opt("version")})"
                                else -> "محدّث"
                            })
                        }
                    } else {
                        val a = r.optJSONArray("results")
                        for (n in 0 until (a?.length() ?: 0)) {
                            val s = a!!.optJSONObject(n) ?: continue
                            val st = s.optString("store")
                            if (s.optBoolean("ok")) {
                                val did = (s.optJSONArray("applied")?.length() ?: 0) > 0
                                if (did) changed++
                                acc.add(st + ": " + (if (did) "رُفع (${s.opt("from")} ← ${s.opt("to")})" else "لا جديد"))
                            } else { failed++; acc.add(st + ": فشل — " + s.optString("error")) }
                        }
                    }
                    lines = acc.toList()
                    val nx = if (r.isNull("next")) -1 else r.optInt("next", -1)
                    head = "جارٍ المعالجة… ${acc.size} من $total"
                    ok = true
                    if (nx < 0) break
                    offset = nx
                }
                ok = failed == 0
                head = if (total == 0) "لا يوجد محل له رمز وصول محفوظ."
                else if (action == "status") "آخر إصدار $latest · الفحص $total محل" + (if (failed > 0) " · تعذر $failed" else "")
                else if (failed > 0) "فشل $failed محل، راجع التفاصيل." else if (changed > 0) "رُفعت التعديلات على $changed محل." else "ليس هناك تعديلات نحتاج إلى رفعها."
            } catch (e: ApiError) { head = e.message; ok = false }
            busy = false
        }
    }

    ToolCard("☁️ تعديلات سحابات المحلات") {
        Text("يطبّق تعديلات هيكل القاعدة على سحابات كل المحلات التي لها رمز وصول.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(enabled = !busy, onClick = { run("status") }, modifier = Modifier.weight(1f)) { Text("فحص") }
            Button(enabled = !busy, onClick = { run("apply") }, modifier = Modifier.weight(2f)) { Text(if (busy) "…" else "رفع تعديلات السحابات") }
        }
        head?.let { Text(it, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = if (ok) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error) }
        lines.forEach { Text("• $it", fontSize = 12.sp) }
    }
}

/** حدود قراءة الصور بالذكاء الاصطناعي. */
@Composable
private fun AiLimitsCard(key: String) {
    var enabled by remember { mutableStateOf(true) }
    var perStore by remember { mutableStateOf("40") }
    var global by remember { mutableStateOf("400") }
    var window by remember { mutableStateOf("day") }
    var stats by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf<String?>(null) }
    var ok by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var tick by remember { mutableStateOf(0) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(tick) {
        try {
            val r = Api.call(key, "limits_get", "shop-admin-limits")
            val ai = r.optJSONObject("ai") ?: JSONObject()
            enabled = ai.optBoolean("enabled", true)
            perStore = ai.optInt("perStoreDaily", 40).toString()
            global = ai.optInt("globalLimit", 400).toString()
            window = if (ai.optString("globalWindow") == "5h") "5h" else "day"
            val st = r.optJSONObject("stats")
            stats = if (st != null) "استُخدم اليوم: ${st.optInt("today")} صورة · ضمن فترة الحد الكلي: ${st.optInt("window")} من $global" else ""
        } catch (e: ApiError) { msg = e.message; ok = false }
    }

    ToolCard("✨ حدود قراءة الصور بالذكاء الاصطناعي") {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("الميزة مفعّلة لكل المتاجر", modifier = Modifier.weight(1f), fontSize = 13.sp)
            Switch(checked = enabled, onCheckedChange = { enabled = it })
        }
        OutlinedTextField(perStore, { perStore = it.filter(Char::isDigit) }, label = { Text("المسموح لكل صاحب متجر باليوم") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(global, { global = it.filter(Char::isDigit) }, label = { Text("الحد الكلي لكل المتاجر") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (window == "day") Button(onClick = {}, modifier = Modifier.weight(1f)) { Text("في اليوم") } else OutlinedButton(onClick = { window = "day" }, modifier = Modifier.weight(1f)) { Text("في اليوم") }
            if (window == "5h") Button(onClick = {}, modifier = Modifier.weight(1f)) { Text("كل 5 ساعات") } else OutlinedButton(onClick = { window = "5h" }, modifier = Modifier.weight(1f)) { Text("كل 5 ساعات") }
        }
        if (stats.isNotEmpty()) Text(stats, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(2.dp))
        Button(enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = {
            busy = true; msg = null
            scope.launch {
                try {
                    Api.call(key, "limits_set", "shop-admin-limits") {
                        put("kind", "ai")
                        put("values", JSONObject().put("enabled", enabled).put("perStoreDaily", perStore.toIntOrNull() ?: 0).put("globalLimit", global.toIntOrNull() ?: 0).put("globalWindow", window))
                    }
                    msg = "تم الحفظ. يسري فوراً على كل المتاجر."; ok = true; tick++
                } catch (e: ApiError) { msg = e.message; ok = false }
                busy = false
            }
        }) { Text(if (busy) "…" else "حفظ الحدود") }
        msg?.let { Text(it, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (ok) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error) }
    }
}

private fun ago(iso: String): String {
    val t = Dates.parseIso(iso)
    if (t <= 0) return ""
    val m = (System.currentTimeMillis() - t) / 60000
    return when {
        m < 60 -> "منذ ${maxOf(m, 1)} دقيقة"
        m < 1440 -> "منذ ${m / 60} ساعة"
        else -> "منذ ${m / 1440} يوم"
    }
}

/** تحذيرات السحابات التي لم تردّ على الفحص اليومي (تختفي تلقائياً عند أول رد ناجح). */
suspend fun loadAlerts(key: String): List<JSONObject> {
    val a = Api.call(key, "alerts_list").optJSONArray("alerts") ?: return emptyList()
    return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
}

@Composable
fun AlertsBanner(key: String, tick: Int, onClick: () -> Unit) {
    var alerts by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    LaunchedEffect(tick) { alerts = try { loadAlerts(key) } catch (e: ApiError) { emptyList() } }
    if (alerts.isEmpty()) return
    Card(
        modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp).clickable { onClick() },
        colors = CardDefaults.cardColors(containerColor = Color(0xFF4A1A1A)),
        shape = RoundedCornerShape(12.dp),
    ) {
        Column(Modifier.padding(12.dp)) {
            Text("⚠ ${alerts.size} سحابة لا ترد", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.error)
            Text(alerts.joinToString("، ") { it.optString("store") }, fontSize = 12.sp)
        }
    }
}

@Composable
private fun AlertsCard(key: String) {
    var alerts by remember { mutableStateOf<List<JSONObject>?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableStateOf(0) }
    LaunchedEffect(tick) { try { alerts = loadAlerts(key); err = null } catch (e: ApiError) { err = e.message } }
    ToolCard("⚠ تحذيرات السحابات") {
        Text("يفحص الخادم سحابات المحلات يومياً، ويحفظ هنا ما لم يردّ فقط. يختفي التحذير تلقائياً عند أول رد ناجح.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        err?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp) }
        val a = alerts
        if (a != null && a.isEmpty()) Text("✓ كل السحابات تردّ.", color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.Bold, fontSize = 13.sp)
        a?.forEach {
            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Text(it.optString("store"), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.error)
                Text("لا ترد ${ago(it.optString("first_failed_at"))} · فشل ${it.optInt("fail_count", 1)} مرة", fontSize = 12.sp)
                Text(it.optString("last_error").take(120), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        OutlinedButton(onClick = { tick++ }, modifier = Modifier.fillMaxWidth()) { Text("تحديث") }
    }
}
