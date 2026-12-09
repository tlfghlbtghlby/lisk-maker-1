package com.mufakir.nativeapp

import android.content.Context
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
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** جلسات الأجهزة: نفس صيغة تطبيق الويب (collection=sessions, id=sess_<uid>_<deviceId>) ليرى الكمبيوتر والهاتف بعضهما. */
object SessionRepo {
    /** الجلسة "متصلة الآن" إذا نبضت خلال آخر دقيقتين (النبض كل 20 ثانية). الجلسة لا تُخفى أبداً بانقطاع اتصالها. */
    private const val ONLINE_MS = 2 * 60 * 1000L

    fun deviceId(ctx: Context): String {
        val sp = ctx.getSharedPreferences("mufakir_device", Context.MODE_PRIVATE)
        var id = sp.getString("device_id", null)
        if (id.isNullOrBlank()) {
            id = "dev_" + System.currentTimeMillis().toString(36) + "_" + (100000..999999).random().toString(36)
            sp.edit().putString("device_id", id).apply()
        }
        return id
    }

    fun docId(ctx: Context, s: Session) = "sess_${s.uid}_${deviceId(ctx)}"
    private fun iso(ms: Long = System.currentTimeMillis()): String =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(ms))

    private fun parseMs(s: String): Long = try {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.parse(s.take(19))?.time ?: 0L
    } catch (e: Exception) { 0L }

    fun isOnline(lastActive: String): Boolean {
        val t = parseMs(lastActive)
        return t > 0 && System.currentTimeMillis() - t < ONLINE_MS
    }

    /** "آخر ظهور" بالعربية: قبل دقائق/ساعات/أيام. */
    fun lastSeenText(lastActive: String): String {
        val t = parseMs(lastActive)
        if (t <= 0) return "غير معروف"
        val min = (System.currentTimeMillis() - t).coerceAtLeast(0L) / 60000
        return when {
            min < 1 -> "قبل لحظات"
            min < 60 -> "قبل $min دقيقة"
            min < 60 * 24 -> "قبل ${min / 60} ساعة"
            else -> "قبل ${min / (60 * 24)} يوم"
        }
    }

    /** نوع التطبيق في وثيقة الجلسة: android | windows | web (التطبيق الأصلي دائماً android). */
    const val PLATFORM = "android"

    /** رسالة رفض الخادم لحد الأجهزة (تُعرض عند الخروج). */
    @Volatile var limitMessage: String? = null
    object BuildConfigVersion { fun name(ctx: android.content.Context): String = try { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "0" } catch (e: Exception) { "0" } }

    fun platformLabel(p: String): String = when (p) {
        "android" -> "تطبيق أندرويد"
        "windows" -> "تطبيق ويندوز"
        else -> "ويب (متصفح)"
    }

    /** يسجّل نبضة هذا الجهاز. يعيد false إن أُنهيت جلسته من جهاز آخر (يجب الخروج). أخطاء الشبكة تُتجاهل (true). */
    suspend fun beat(ctx: Context, s: Session, activeShiftId: String?, who: String = "", role: String = ""): Boolean {
        return try {
            val cfg = CloudCfg.MAIN
            val id = docId(ctx, s)
            val prev = SessionApi.get(s, id)
            if (prev != null && prev.optBoolean("terminated", false)) {
                try { SessionApi.delete(s, id) } catch (e: Exception) { }
                return false
            }
            val now = iso()
            val doc = JSONObject().put("id", id).put("deviceId", deviceId(ctx)).put("userId", s.uid)
                .put("deviceName", "هاتف أندرويد (التطبيق الأصلي)").put("deviceType", "mobile").put("platform", PLATFORM)
                .put("appVersion", "native-" + BuildConfigVersion.name(ctx)).put("supportsDelta", true)
                .put("os", "Android " + android.os.Build.VERSION.RELEASE).put("browser", "تطبيق المفكر الأصلي")
                .put("location", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL)
                .put("lastActive", now).put("createdAt", prev?.optString("createdAt")?.ifEmpty { null } ?: now)
                .put("terminated", false)
            if (activeShiftId != null) doc.put("activeShiftId", activeShiftId)
            if (who.isNotEmpty()) doc.put("sessionWho", who)
            if (role.isNotEmpty()) doc.put("sessionRole", role)
            SessionApi.upsert(s, id, doc)
            true
        } catch (e: Exception) {
            // رفض الخادم لحد الأجهزة: DEVICE_LIMIT:<platform>:<limit>
            val m = Regex("DEVICE_LIMIT:(android|web|windows):(\\d+)").find(e.message ?: "")
            if (m != null) {
                val lim = m.groupValues[2].toInt()
                limitMessage = if (lim == 0) "تسجيل الدخول من (تطبيق أندرويد) غير مسموح لهذا الحساب. يرجى مراجعة الإدارة."
                else "بلغ هذا الحساب الحد الأقصى للأجهزة المسموحة من نوع (تطبيق أندرويد): $lim. أنهِ جلسة أحد الأجهزة من جهاز آخر مسجل أو راجع الإدارة."
                false
            } else true
        }
    }

    suspend fun remove(ctx: Context, s: Session) {
        try { SessionApi.delete(s, docId(ctx, s)) } catch (e: Exception) { }
    }

    suspend fun list(ctx: Context, s: Session): List<JSONObject> {
        // لا نُخفي الجلسة بانقطاع اتصالها: تبقى مع "آخر ظهور" إلى أن ينهيها المالك.
        return SessionApi.list(s)
            .filter { it.optString("userId") == s.uid && !it.optBoolean("terminated", false) }
            .sortedByDescending { it.optString("lastActive") }
    }

    /** إنهاء جلسة جهاز آخر: نضع علامة إنهاء فيلتقطها ذلك الجهاز ويخرج. */
    /** تسمية جهاز وتعيينه (أو إلغاؤه) جهازاً رئيسياً للمدير؛ تُحفظ في إعدادات المحل فتظهر في الويب والأندرويد. */
    suspend fun saveDeviceLabel(s: Session, deviceId: String, name: String, slot: String, setMain: Boolean?): Pair<JSONObject, JSONObject> {
        val tx = Tx(s).init()
        val st = tx.settings()
        val labels = st.optJSONObject("deviceLabels") ?: JSONObject().also { st.put("deviceLabels", it) }
        if (name.isEmpty()) labels.remove(deviceId) else labels.put(deviceId, name)
        val mains = st.optJSONObject("mainDevices") ?: JSONObject().also { st.put("mainDevices", it) }
        if (setMain == true) mains.put(slot, deviceId) else if (setMain == false && mains.optString(slot) == deviceId) mains.remove(slot)
        tx.settingsChanged(); tx.commit()
        return JSONObject(labels.toString()) to JSONObject(mains.toString())
    }

    suspend fun terminate(s: Session, doc: JSONObject) {
        val id = doc.optString("id")
        val cur = SessionApi.get(s, id) ?: return
        if (cur.optString("userId") != s.uid) throw CloudException("لا يمكن إنهاء هذه الجلسة.")
        cur.put("terminated", true).put("terminatedAt", iso())
        SessionApi.upsert(s, id, cur)
    }
}

/** نبض الجلسة كل 20 ثانية؛ عند إنهاء الجلسة من جهاز آخر يُستدعى onKicked. */
@Composable
fun SessionHeartbeat(session: Session, activeShiftId: String?, who: String, role: String, onKicked: () -> Unit) {
    val ctx = LocalContext.current
    LaunchedEffect(session.uid, activeShiftId, who) {
        while (true) {
            if (!SessionRepo.beat(ctx, session, activeShiftId, who, role)) {
                SessionRepo.limitMessage?.let { android.widget.Toast.makeText(ctx, it, android.widget.Toast.LENGTH_LONG).show(); SessionRepo.limitMessage = null }
                onKicked(); break
            }
            delay(20_000)
        }
    }
}

@Composable
fun SessionsScreen(session: Session, summary: StoreSummary?, isAdmin: Boolean, canTerminate: Boolean, onBack: () -> Unit, onLogout: () -> Unit, onChanged: () -> Unit = {}) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var msg by remember { mutableStateOf<String?>(null) }
    var confirm by remember { mutableStateOf<JSONObject?>(null) }
    var tick by remember { mutableStateOf(0) }
    val myId = SessionRepo.docId(ctx, session)
    var labels by remember(summary) { mutableStateOf(summary?.settingsRaw?.optJSONObject("deviceLabels") ?: JSONObject()) }
    var mains by remember(summary) { mutableStateOf(summary?.settingsRaw?.optJSONObject("mainDevices") ?: JSONObject()) }
    var editing by remember { mutableStateOf<JSONObject?>(null) }
    var nameDraft by remember { mutableStateOf("") }
    fun slotOf(d: JSONObject) = if (d.optString("platform") == "android") "android" else "web"
    fun labelOf(d: JSONObject): String? {
        val id = d.optString("deviceId")
        val n = labels.optString(id, "").trim()
        val main = mains.optString("web") == id || mains.optString("android") == id
        if (n.isEmpty() && !main) return null
        return (n.ifEmpty { "جهاز المدير" }) + if (main) " ★" else ""
    }

    LaunchedEffect(tick) {
        while (true) {
            try { items = SessionRepo.list(ctx, session); msg = null }
            catch (e: Exception) { msg = "تعذر تحميل الجلسات. تحقق من الإنترنت." }
            loading = false
            delay(10_000)
        }
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState())) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("الأجهزة المتصلة", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            IconButton(onClick = { tick++ }) { Icon(Icons.Filled.Refresh, "تحديث") }
        }
        Spacer(Modifier.height(8.dp))
        Text("الأجهزة المسجّلة بهذا الحساب (${items.size}). يبقى الجهاز مسجلاً حتى لو انقطع اتصاله، إلى أن تنهي جلسته؛ ويخرج فور اتصاله التالي بالإنترنت.", fontSize = 12.sp, color = cs.onSurfaceVariant)
        msg?.let { Spacer(Modifier.height(8.dp)); Text(it, fontSize = 12.sp, color = cs.error) }
        Spacer(Modifier.height(12.dp))
        if (loading) Text("جارٍ التحميل…", color = cs.onSurfaceVariant)
        else if (items.isEmpty()) Text("لا توجد جلسات نشطة.", color = cs.onSurfaceVariant)
        items.forEach { d ->
            val mine = d.optString("id") == myId
            Column(Modifier.fillMaxWidth().padding(bottom = 10.dp).clip(RoundedCornerShape(18.dp)).background(if (mine) cs.primaryContainer else cs.surface).padding(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(labelOf(d) ?: d.optString("deviceName"), Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = if (mine) cs.onPrimaryContainer else cs.onSurface)
                    if (mine) Text("هذا الجهاز", fontSize = 11.sp, color = cs.primary, fontWeight = FontWeight.Bold)
                }
                Text(SessionRepo.platformLabel(d.optString("platform")) + " — " + listOf(d.optString("os"), d.optString("browser")).filter { it.isNotEmpty() }.joinToString(" — "), fontSize = 12.sp, color = cs.onSurfaceVariant)
                if (d.optString("sessionWho").isNotEmpty()) Text("الجلسة: " + d.optString("sessionWho"), fontSize = 12.sp, color = cs.onSurfaceVariant)
                val online = SessionRepo.isOnline(d.optString("lastActive"))
                Text(
                    if (online) "● متصل الآن" else "○ غير متصل — آخر ظهور: " + SessionRepo.lastSeenText(d.optString("lastActive")),
                    fontSize = 11.sp, fontWeight = FontWeight.Bold,
                    color = if (online) cs.primary else cs.onSurfaceVariant,
                )
                if (isAdmin) {
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(onClick = { editing = d; nameDraft = labels.optString(d.optString("deviceId"), "") }, shape = RoundedCornerShape(12.dp)) { Text("تسمية الجهاز / الجهاز الرئيسي") }
                }
                if (mine || canTerminate) {
                    Spacer(Modifier.height(8.dp))
                    FilledTonalButton(onClick = { confirm = d }, shape = RoundedCornerShape(12.dp)) { Text(if (mine) "تسجيل الخروج من هذا الجهاز" else "إنهاء جلسة هذا الجهاز") }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
    editing?.let { d ->
        val devId = d.optString("deviceId")
        val isMain = mains.optString(slotOf(d)) == devId
        AlertDialog(
            onDismissRequest = { editing = null },
            title = { Text("اسم الجهاز") },
            text = {
                Column {
                    OutlinedTextField(value = nameDraft, onValueChange = { nameDraft = it }, singleLine = true, label = { Text("مثل: كاشير 1، هاتف المدير") })
                    Spacer(Modifier.height(8.dp))
                    Text(if (isMain) "هذا الجهاز هو الجهاز الرئيسي للمدير (" + (if (slotOf(d) == "android") "أندرويد" else "ويب/ويندوز") + ")." else "يمكنك جعله الجهاز الرئيسي للمدير ضمن نوعه.", fontSize = 12.sp, color = cs.onSurfaceVariant)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val name = nameDraft.trim(); editing = null
                    scope.launch {
                        try { val r = SessionRepo.saveDeviceLabel(session, devId, name, slotOf(d), null); labels = r.first; mains = r.second; onChanged(); msg = "تم الحفظ." }
                        catch (e: Exception) { msg = "تعذر الحفظ. تحقق من الإنترنت." }
                    }
                }) { Text("حفظ") }
            },
            dismissButton = {
                Row {
                    TextButton(onClick = {
                        val name = nameDraft.trim(); editing = null
                        scope.launch {
                            try { val r = SessionRepo.saveDeviceLabel(session, devId, name, slotOf(d), !isMain); labels = r.first; mains = r.second; onChanged(); msg = "تم الحفظ." }
                            catch (e: Exception) { msg = "تعذر الحفظ. تحقق من الإنترنت." }
                        }
                    }) { Text(if (isMain) "إلغاء كونه رئيسياً" else "اجعله رئيسياً") }
                    TextButton(onClick = { editing = null }) { Text("إلغاء") }
                }
            },
        )
    }
    confirm?.let { d ->
        val mine = d.optString("id") == myId
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(if (mine) "تسجيل الخروج؟" else "إنهاء الجلسة؟") },
            text = { Text(if (mine) "سيُسجَّل خروجك من هذا الجهاز." else "سيُسجَّل خروج «" + d.optString("deviceName") + "» عن بُعد." + if (SessionRepo.isOnline(d.optString("lastActive"))) "" else "\n\nهذا الجهاز غير متصل حالياً؛ سيخرج تلقائياً عند اتصاله بالإنترنت المرة القادمة.") },
            confirmButton = {
                TextButton(onClick = {
                    confirm = null
                    scope.launch {
                        try {
                            if (mine) { SessionRepo.remove(ctx, session); onLogout() }
                            else { SessionRepo.terminate(session, d); items = items.filter { it.optString("id") != d.optString("id") }; msg = "تم إنهاء الجلسة." }
                        } catch (e: Exception) { msg = "تعذر إنهاء الجلسة. تحقق من الإنترنت وحاول مجدداً." }
                    }
                }) { Text("نعم") }
            },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("إلغاء") } },
        )
    }
}


/** جلسات الأجهزة عبر دالة الخادم session-api (الهوية: uid + تجزئة كلمة المرور). يرجع للمسار القديم إن لم تتوفر الدالة. */
object SessionApi {
    private suspend fun call(s: Session, op: String, id: String? = null, doc: JSONObject? = null): JSONObject? {
        if (s.pwHash.isEmpty()) return null
        val body = JSONObject().put("op", op).put("uid", s.uid).put("passwordHash", s.pwHash)
        if (id != null) body.put("id", id)
        if (doc != null) body.put("doc", doc)
        val (code, txt) = try {
            Cloud.postJsonText(CloudCfg.MAIN.url + "/functions/v1/session-api", CloudCfg.MAIN.key, body)
        } catch (e: Exception) { return null }
        val j = try { JSONObject(txt) } catch (e: Exception) { JSONObject() }
        if (code in 200..299 && j.optBoolean("ok")) return j
        if (code == 404) return null
        throw CloudException(j.optString("message").ifEmpty { j.optString("error", "failed") })
    }

    suspend fun get(s: Session, id: String): JSONObject? {
        val j = call(s, "get", id) ?: return Cloud.getDoc(CloudCfg.MAIN, "sessions", id)
        return j.optJSONObject("data")
    }

    suspend fun list(s: Session): List<JSONObject> {
        val j = call(s, "list") ?: return Cloud.listByPrefix(CloudCfg.MAIN, "sessions", "sess_${s.uid}_")
        val rows = j.optJSONArray("rows") ?: return emptyList()
        return (0 until rows.length()).mapNotNull { rows.optJSONObject(it)?.optJSONObject("data") }
    }

    suspend fun upsert(s: Session, id: String, doc: JSONObject) {
        if (call(s, "upsert", id, doc) == null) Cloud.upsertDoc(CloudCfg.MAIN, "sessions", id, doc)
    }

    suspend fun delete(s: Session, id: String) {
        if (call(s, "delete", id) == null) Cloud.deleteDoc(CloudCfg.MAIN, "sessions", id)
    }
}
