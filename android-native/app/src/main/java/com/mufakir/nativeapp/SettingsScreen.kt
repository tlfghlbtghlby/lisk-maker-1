package com.mufakir.nativeapp

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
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
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

object TgImages {
    private const val FN = "/functions/v1/telegram-bot"
    private const val ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    private suspend fun call(body: JSONObject): JSONObject {
        val (code, t) = Cloud.postJsonText(CloudCfg.MAIN.url + FN, CloudCfg.MAIN.key, body)
        val j = try { JSONObject(t) } catch (e: Exception) { JSONObject() }
        if (code !in 200..299) throw CloudException(j.optString("error").ifEmpty { "http_$code" })
        return j
    }

    private suspend fun editTg(s: Session, f: (JSONObject) -> Unit) {
        val tx = Tx(s).init(); val st = tx.settings()
        f(st.optJSONObject("telegram") ?: JSONObject().also { st.put("telegram", it) }); tx.settingsChanged(); tx.commit()
    }

    /** تسجيل رمز مجموعة الصور ثم فتح رابط إضافة البوت للمجموعة. */
    suspend fun linkUrl(s: Session, st: JSONObject): String {
        val tg = st.optJSONObject("telegram") ?: throw CloudException("فعّل ربط التليجرام للمتجر أولاً من تطبيق الويب (الإعدادات ← التليجرام).")
        val secret = tg.optString("secret"); if (secret.isEmpty()) throw CloudException("فعّل ربط التليجرام للمتجر أولاً من تطبيق الويب.")
        val code = tg.optString("imgCode").ifEmpty { "IM-" + (1..8).map { ALPHA[java.security.SecureRandom().nextInt(ALPHA.length)] }.joinToString("") }
        call(JSONObject().put("action", "register").put("storeUid", s.uid).put("secret", secret).put("kind", "images").put("code", code).put("storeName", s.storeName))
        var bot = tg.optString("botUsername")
        if (bot.isEmpty()) bot = call(JSONObject().put("action", "info")).optString("username")
        val b = bot
        editTg(s) { it.put("imgCode", code); if (b.isNotEmpty()) it.put("botUsername", b) }
        if (bot.isEmpty()) throw CloudException("تعذر معرفة اسم البوت.")
        return "https://t.me/$bot?startgroup=$code&admin=post_messages"
    }

    suspend fun check(s: Session, st: JSONObject): Boolean {
        val secret = st.optJSONObject("telegram")?.optString("secret").orEmpty()
        val r = call(JSONObject().put("action", "status").put("storeUid", s.uid).put("secret", secret).put("kind", "images"))
        val linked = r.optInt("linked", 0) > 0
        editTg(s) { it.put("imgLinked", linked) }
        return linked
    }

    /** المحل له مكان خاص لحفظ الصور (يُغني عن تليجرام) */
    fun cloudMode(s: Session, st: JSONObject) = (st.optString("cloudImgBase").isNotEmpty() || s.cloud != null) && st.optString("checkerImgSource") != "telegram"

    /** يرفع صور المواد المحلية غير المرفوعة (صورة كل ~3 ثوانٍ) ويحفظ ربطها في settings.tgImageMap. */
    suspend fun upload(ctx: android.content.Context, s: Session, st: JSONObject, products: List<Prod>, progress: (String) -> Unit): String {
        if (cloudMode(s, st)) {
            val cm = st.optJSONObject("cloudImgMap") ?: JSONObject()
            val todoC = products.filter { LocalImages.has(ctx, it.id) && !cm.has(it.id) }
            if (todoC.isEmpty()) return if (LocalImages.count(ctx) > 0) "كل الصور مرفوعة مسبقاً." else "لا توجد صور محلية للمواد على هذا الجهاز."
            var n = 0
            for (p in todoC) {
                progress("جاري الرفع... $n/${todoC.size}")
                val e = R2Upload.upload(ctx, s, p.id)
                if (e != null) return "رُفعت $n صورة، ثم توقف الرفع: $e"
                n++
            }
            return "اكتمل الرفع: رُفعت $n صورة."
        }
        val secret = st.optJSONObject("telegram")?.optString("secret").orEmpty()
        if (secret.isEmpty()) throw CloudException("فعّل ربط التليجرام للمتجر أولاً.")
        val map = JSONObject((st.optJSONObject("tgImageMap") ?: JSONObject()).toString())
        val todo = products.filter { LocalImages.has(ctx, it.id) && !map.has(it.id) }
        if (todo.isEmpty()) return if (LocalImages.count(ctx) > 0) "كل الصور مرفوعة مسبقاً." else "لا توجد صور محلية للمواد على هذا الجهاز."
        suspend fun saveMap() { val tx = Tx(s).init(); val sx = tx.settings(); val cur = sx.optJSONObject("tgImageMap") ?: JSONObject().also { sx.put("tgImageMap", it) }
            map.keys().forEach { k -> cur.put(k, map.get(k)) }; tx.settingsChanged(); tx.commit() }
        var done = 0; var skipped = 0
        for (p in todo) {
            val f = File(File(ctx.filesDir, "product_images"), p.id.replace(Regex("[^A-Za-z0-9_-]"), "_") + ".jpg")
            val b64 = try { android.util.Base64.encodeToString(f.readBytes(), android.util.Base64.NO_WRAP) } catch (e: Exception) { "" }
            if (b64.isEmpty()) { skipped++; continue }
            progress("جاري الرفع... $done/${todo.size}")
            var ok = false
            for (attempt in 0 until 3) {
                val r = try {
                    call(JSONObject().put("action", "img_upload").put("storeUid", s.uid).put("secret", secret)
                        .put("items", JSONArray().put(JSONObject().put("pid", p.id).put("name", p.name).put("b64", b64))))
                } catch (e: CloudException) {
                    if (e.message == "no_images_chat") { saveMap(); throw CloudException("مجموعة الصور غير مرتبطة. اربطها أولاً.") }
                    throw e
                }
                val it = r.optJSONArray("results")?.optJSONObject(0)
                if (it != null && it.optString("file_id").isNotEmpty()) { map.put(p.id, it.optString("file_id")); ok = true; break }
                else if (it?.optString("error") == "rate") delay((it.optInt("retryAfter", 10) * 1000 + 500).toLong())
                else { skipped++; break }
            }
            if (ok) { done++; if (done % 10 == 0) saveMap() }
            delay(3200)
        }
        saveMap()
        return "اكتمل الرفع: رُفعت $done صورة" + (if (skipped > 0) "، وتعذّر $skipped" else "") + "."
    }
}

object SettingsRepo {
    suspend fun setKey(s: Session, key: String, v: Any) {
        val tx = Tx(s).init(); tx.settings().put(key, v); tx.settingsChanged(); tx.commit()
    }

    suspend fun saveStore(s: Session, name: String, currency: String, footer: String, phone: String, address: String) {
        val tx = Tx(s).init(); val st = tx.settings()
        st.put("storeName", name.trim()).put("currency", currency.trim().ifEmpty { "د.ع" }).put("invoiceFooterNote", footer.trim())
            .put("phone", phone.trim()).put("address", address.trim()).put("profileAt", isoNow()) // ختم الوقت: ويندوز يعتمد الأحدث
        tx.settingsChanged(); tx.commit()
    }

    suspend fun addPreset(s: Session, name: String, code: String, cashier: String) {
        if (name.isBlank() || code.isBlank()) throw CloudException("اكتب اسم الشفت ورمزه السري.")
        val tx = Tx(s).init(); val st = tx.settings()
        val a = st.optJSONArray("presetShifts") ?: JSONArray().also { st.put("presetShifts", it) }
        a.put(JSONObject().put("id", "preset_" + System.currentTimeMillis() + "_" + (1000..9999).random().toString(36)).put("name", name.trim()).put("code", code.trim())
            .put("cashierName", cashier.trim()).put("createdAt", isoNow()).put("createdBy", s.displayName))
        tx.settingsChanged(); tx.commit()
    }

    suspend fun deletePreset(s: Session, id: String) {
        val tx = Tx(s).init(); val st = tx.settings()
        val old = st.optJSONArray("presetShifts") ?: JSONArray(); val na = JSONArray()
        for (i in 0 until old.length()) { val x = old.optJSONObject(i); if (x?.optString("id") != id) na.put(old.get(i)) }
        st.put("presetShifts", na); tx.settingsChanged(); tx.commit()
    }
}

@Composable
fun SettingsScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val st = sm?.settingsRaw ?: JSONObject()
    var name by remember(st) { mutableStateOf(st.optString("storeName").ifEmpty { session.storeName }) }
    var currency by remember(st) { mutableStateOf(st.optString("currency", "د.ع").ifEmpty { "د.ع" }) }
    var footer by remember(st) { mutableStateOf(st.optString("invoiceFooterNote")) }
    var shopPhone by remember(st) { mutableStateOf(st.optString("phone")) }
    var shopAddr by remember(st) { mutableStateOf(st.optString("address")) }
    var pName by remember { mutableStateOf("") }
    var pCode by remember { mutableStateOf("") }
    var pCashier by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf<String?>(null) }
    var tgMsg by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var oldPw by remember { mutableStateOf("") }
    var newPw by remember { mutableStateOf("") }
    var newPw2 by remember { mutableStateOf("") }
    var pwBusy by remember { mutableStateOf(false) }
    var pwMsg by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    fun run(block: suspend () -> Unit) { busy = true; msg = null; scope.launch { try { block(); onChanged() } catch (e: Exception) { msg = e.msg }; busy = false } }
    val tg = st.optJSONObject("telegram")
    val cloudMode = TgImages.cloudMode(session, st)
    val syncOn = st.optBoolean("imgCloudSync", true)
    val cmap = st.optJSONObject("cloudImgMap") ?: JSONObject()
    val localIds = (sm?.items ?: emptyList()).filter { LocalImages.has(ctx, it.id) }
    val localCount = localIds.size
    val uploadedCount = localIds.count { cmap.has(it.id) }
    val mapped = st.optJSONObject(if (cloudMode) "cloudImgMap" else "tgImageMap")?.length() ?: 0

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("الإعدادات", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        if (msg != null) Text(msg!!, color = cs.error, fontSize = 12.sp)
        Card3("بيانات المتجر") {
            OutlinedTextField(name, { name = it }, label = { Text("اسم المتجر (يظهر على الوصل)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(currency, { currency = it }, label = { Text("العملة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(shopPhone, { shopPhone = it }, label = { Text("هاتف المحل") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(shopAddr, { shopAddr = it }, label = { Text("عنوان المحل") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(footer, { footer = it }, label = { Text("ملاحظة أسفل الوصل") }, modifier = Modifier.fillMaxWidth())
            Button(enabled = !busy, onClick = { run { SettingsRepo.saveStore(session, name, currency, footer, shopPhone, shopAddr) } }, shape = RoundedCornerShape(14.dp)) { Text("حفظ") }
        }
        UsdRateCard(session, sm, onChanged)
        Card3("الشفتات المعدّة") {
            val presets = sm?.presets ?: emptyList()
            if (presets.isEmpty()) Text("لا توجد شفتات معدّة.", fontSize = 12.sp, color = cs.onSurfaceVariant)
            presets.forEach { p ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(p.name + (if (p.cashier.isNotEmpty()) " · " + p.cashier else ""), Modifier.weight(1f), fontSize = 13.sp)
                    IconButton(enabled = !busy, onClick = { run { SettingsRepo.deletePreset(session, p.id) } }) { Icon(Icons.Filled.Delete, "حذف", tint = cs.error) }
                }
            }
            OutlinedTextField(pName, { pName = it }, label = { Text("اسم الشفت (صباحي...)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(pCode, { pCode = it }, label = { Text("الرمز السري") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(pCashier, { pCashier = it }, label = { Text("اسم الكاشير (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            FilledTonalButton(enabled = !busy, onClick = { run { SettingsRepo.addPreset(session, pName, pCode, pCashier); pName = ""; pCode = ""; pCashier = "" } }) { Text("إضافة شفت") }
        }
        Card3(if (cloudMode) "صور المواد" else "صور المواد على تليجرام") {
            Text(if (cloudMode) "تُرفع صور المواد المحفوظة على هذا الهاتف إلى حسابك، فتظهر على أجهزتك الأخرى وفي صفحة قارئ الأسعار للزبائن." else "تُرفع صور المواد المحفوظة على هذا الهاتف إلى مجموعة تليجرام خاصة، فتظهر في صفحة قارئ الأسعار للزبائن.", fontSize = 12.sp, color = cs.onSurfaceVariant)
            Text((if (cloudMode) "الصور تُحفظ في حسابك" else if (tg?.optBoolean("imgLinked", false) == true) "المجموعة مرتبطة ✅" else "المجموعة غير مرتبطة") + " · صور مرفوعة: $mapped · صور محلية: ${LocalImages.count(ctx)}", fontSize = 12.sp)
            Row(verticalAlignment = Alignment.CenterVertically) {
                androidx.compose.material3.Switch(checked = syncOn, onCheckedChange = { v -> ImgSync.on = v; run { SettingsRepo.setKey(session, "imgCloudSync", v) } })
                Spacer(Modifier.size(8.dp))
                Text("مزامنة صور المواد مع حسابي (رفع وتنزيل تلقائي). عند الإطفاء تبقى الصور على هذا الهاتف فقط.", fontSize = 12.sp)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("مصدر صور قارئ الأسعار:", fontSize = 12.sp)
                listOf("cloud" to "حسابي", "telegram" to "تليجرام").forEach { (k, l) ->
                    androidx.compose.material3.FilterChip(selected = (st.optString("checkerImgSource").ifEmpty { "cloud" }) == k, onClick = { run { SettingsRepo.setKey(session, "checkerImgSource", k) } }, label = { Text(l) })
                }
            }
            if (syncOn) {
                androidx.compose.material3.LinearProgressIndicator(progress = { if (localCount == 0) 1f else uploadedCount.toFloat() / localCount }, modifier = Modifier.fillMaxWidth())
                Text("صور على الهاتف: $localCount · مرفوعة: $uploadedCount · معلّقة: ${localCount - uploadedCount} · نجح رفعها الآن: ${ImgSync.up} · نزلت من الحساب: ${ImgSync.down} · فشلت: ${ImgSync.fail}", fontSize = 12.sp, color = cs.onSurfaceVariant)
            }
            if (!cloudMode) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilledTonalButton(enabled = !busy, onClick = { busy = true; scope.launch {
                    try { val u = TgImages.linkUrl(session, st); ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u))); tgMsg = "اختر المجموعة في تليجرام ثم ارجع واضغط «تحقق»." ; onChanged() }
                    catch (e: Exception) { tgMsg = e.msg }; busy = false } }) { Text("ربط مجموعة") }
                OutlinedButton(enabled = !busy, onClick = { busy = true; scope.launch {
                    tgMsg = try { if (TgImages.check(session, st)) "المجموعة مرتبطة ✅" else "لم تُربط بعد." } catch (e: Exception) { e.msg }; onChanged(); busy = false } }) { Text("تحقق") }
            }
            Button(enabled = !busy, onClick = { busy = true; scope.launch {
                tgMsg = try { TgImages.upload(ctx, session, st, sm?.items ?: emptyList()) { tgMsg = it } } catch (e: Exception) { e.msg }; onChanged(); busy = false } }, shape = RoundedCornerShape(14.dp)) { Text("رفع الصور") }
            if (tgMsg != null) Text(tgMsg!!, fontSize = 12.sp, color = cs.primary)
        }
        Card3("الحساب") {
            Text(session.displayName + " · " + session.storeName, fontSize = 13.sp)
            Text("إصدار التطبيق: " + try { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName } catch (e: Exception) { "" }, fontSize = 12.sp, color = cs.onSurfaceVariant)
        }
        Card3("تغيير كلمة المرور") {
            Text("يتحقق الخادم من كلمة المرور القديمة. بعد 5 محاولات خاطئة يُقفل الحساب 15 دقيقة.", fontSize = 12.sp, color = cs.onSurfaceVariant)
            OutlinedTextField(oldPw, { oldPw = it }, label = { Text("كلمة المرور القديمة") }, singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(newPw, { newPw = it }, label = { Text("كلمة المرور الجديدة (6 فأكثر)") }, singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(newPw2, { newPw2 = it }, label = { Text("تأكيد كلمة المرور الجديدة") }, singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
            if (pwMsg != null) Text(pwMsg!!.second, fontSize = 12.sp, color = if (pwMsg!!.first) cs.primary else cs.error)
            Button(enabled = !pwBusy && oldPw.isNotEmpty() && newPw.isNotEmpty(), shape = RoundedCornerShape(14.dp), onClick = {
                when {
                    newPw.trim().length < 6 -> pwMsg = false to "يجب ألا تقل كلمة المرور الجديدة عن 6 خانات"
                    newPw != newPw2 -> pwMsg = false to "تأكيد كلمة المرور غير مطابق"
                    else -> { pwBusy = true; pwMsg = null; scope.launch {
                        pwMsg = try {
                            val (code, text) = Cloud.postJsonText(CloudCfg.MAIN.url + "/functions/v1/change-password", CloudCfg.MAIN.key,
                                JSONObject().put("uid", session.uid).put("oldPassword", oldPw.trim()).put("newPassword", newPw.trim()))
                            val j = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
                            if (code in 200..299 && j.optBoolean("ok")) { oldPw = ""; newPw = ""; newPw2 = ""; true to "تم حفظ كلمة المرور الجديدة ✅" }
                            else false to j.optString("message").ifEmpty { "تعذر تغيير كلمة المرور" }
                        } catch (e: Exception) { false to "تعذر الاتصال بالخادم" }
                        pwBusy = false
                    } }
                }
            }) { Text(if (pwBusy) "جارٍ الحفظ…" else "تغيير كلمة المرور") }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun Card3(title: String, content: @Composable () -> Unit) {
    val cs = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(cs.surface).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, fontWeight = FontWeight.Bold, fontSize = 15.sp)
        content()
    }
}
