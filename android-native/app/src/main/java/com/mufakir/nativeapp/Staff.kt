package com.mufakir.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilledTonalButton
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private fun sm2(v: Double) = java.text.NumberFormat.getInstance(Locale.US).format(Math.round(v))
private val COMM_TYPES = listOf("percentage_profit" to "% من الربح", "percentage_sales" to "% من المبيعات", "fixed_per_invoice" to "مبلغ لكل قائمة", "fixed_per_piece" to "مبلغ لكل قطعة")

private fun list(o: JSONObject?, k: String): List<JSONObject> { val a = o?.optJSONArray(k) ?: return emptyList(); return (0 until a.length()).mapNotNull { a.optJSONObject(it) } }

class RepEarn(val invoices: Int, val qty: Double, val sales: Double, val commission: Double, val since: String)

object StaffRepo {
    /** نفس computeRepEarnings في الويب: القوائم بعد آخر تصفية. */
    fun earnings(rep: JSONObject, invs: List<Inv>): RepEarn {
        val since = rep.optString("settledAt"); val sinceMs = if (since.isNotEmpty()) isoMillis(since) else 0L
        val l = invs.filter { it.repId == rep.optString("id") && it.status != "returned" && isoMillis(it.iso) > sinceMs }
        var qty = 0.0
        l.forEach { i -> i.items.forEach { qty += Math.max(0.0, it.qty - it.returned) } }
        return RepEarn(l.size, qty, l.sumOf { it.total }, l.sumOf { it.repCommission }, since)
    }

    /** تسجيل/إزالة بصمة هذا الجهاز للمشرف (اختياري؛ كلمة السر تبقى الأساس). */
    suspend fun setSupervisorBio(s: Session, supId: String, bioId: String, label: String, on: Boolean) = edit(s) { st ->
        val sups = st.optJSONArray("supervisors") ?: throw CloudException("المشرف غير موجود.")
        var sup: JSONObject? = null
        for (i in 0 until sups.length()) { val x = sups.optJSONObject(i); if (x?.optString("id") == supId) sup = x }
        val m = sup ?: throw CloudException("المشرف غير موجود.")
        val old = m.optJSONArray("biometrics") ?: JSONArray(); val na = JSONArray()
        for (i in 0 until old.length()) { val x = old.optJSONObject(i); if (x?.optString("id") != bioId) na.put(old.get(i)) }
        if (on) na.put(JSONObject().put("id", bioId).put("label", label).put("native", true).put("createdAt", isoNow()))
        m.put("biometrics", na)
    }

    private suspend fun edit(s: Session, f: (JSONObject) -> Unit) { val tx = Tx(s).init(); f(tx.settings()); tx.settingsChanged(); tx.commit() }

    suspend fun saveRep(s: Session, id: String?, name: String, phone: String, type: String, rate: Double, show: Boolean, active: Boolean) {
        if (name.isBlank()) throw CloudException("اكتب اسم المندوب.")
        edit(s) { st ->
            val a = st.optJSONArray("salesReps") ?: JSONArray().also { st.put("salesReps", it) }
            var o: JSONObject? = null
            if (id != null) for (i in 0 until a.length()) { val x = a.optJSONObject(i); if (x?.optString("id") == id) o = x }
            val iso = isoNow()
            if (o == null) { o = JSONObject().put("id", "rep_" + System.currentTimeMillis() + "_" + (1000..9999).random().toString(36)).put("createdAt", iso); a.put(o) }
            o.put("name", name.trim()).put("phone", phone.trim()).put("commissionType", type).put("commissionRate", rate)
                .put("showOnInvoice", show).put("isActive", active).put("updatedAt", iso)
        }
    }

    suspend fun deleteRep(s: Session, id: String) = edit(s) { st ->
        val old = st.optJSONArray("salesReps") ?: JSONArray(); val na = JSONArray()
        for (i in 0 until old.length()) { val x = old.optJSONObject(i); if (x?.optString("id") != id) na.put(old.get(i)) }
        st.put("salesReps", na)
    }

    suspend fun settleRep(s: Session, id: String, e: RepEarn) {
        val tx = Tx(s).init(); val st = tx.settings()
        val a = st.optJSONArray("salesReps") ?: throw CloudException("المندوب غير موجود.")
        var rep: JSONObject? = null
        for (i in 0 until a.length()) { val x = a.optJSONObject(i); if (x?.optString("id") == id) rep = x }
        val r = rep ?: throw CloudException("المندوب غير موجود.")
        val now = isoNow()
        val old = r.optJSONArray("settlements") ?: JSONArray(); val na = JSONArray()
        na.put(JSONObject().put("id", "st_" + System.currentTimeMillis()).put("date", now).put("amount", e.commission).put("invoiceCount", e.invoices).put("qty", e.qty).put("sales", e.sales))
        for (i in 0 until Math.min(old.length(), 199)) na.put(old.get(i))
        r.put("settledAt", now).put("settlements", na).put("updatedAt", now)
        tx.settingsChanged(); tx.commit()
        val tg = st.optJSONObject("telegram")
        if (s.tgOk && st.optBoolean("enableTelegram", true) && tg != null && tg.optBoolean("enabled", false) && tg.optString("secret").isNotEmpty()) {
            val cu = st.optString("currency", "د.ع").ifEmpty { "د.ع" }
            val t = listOf(Tg.head(s, "💰 <b>تصفية أرباح مندوب</b>"), "👤 ${Tg.e(r.optString("name"))}", "عدد القوائم: ${e.invoices}",
                "المبيعات: ${sm2(e.sales)} $cu", "المبلغ المدفوع: <b>${sm2(e.commission)} $cu</b>").joinToString("\n")
            try { Cloud.postJson(CloudCfg.MAIN.url + "/functions/v1/telegram-bot", CloudCfg.MAIN.key,
                JSONObject().put("action", "notify").put("storeUid", s.uid).put("secret", tg.optString("secret")).put("text", t).put("repId", id).put("repText", t)) } catch (x: Exception) { }
        }
    }

    private suspend fun editAcc(s: Session, f: (JSONObject) -> Unit) = edit(s) { st -> f(st.optJSONObject("accounting") ?: JSONObject().also { st.put("accounting", it) }) }

    suspend fun saveEmp(s: Session, id: String?, f: Map<String, Any>) = editAcc(s) { acc ->
        val a = acc.optJSONArray("employees") ?: JSONArray().also { acc.put("employees", it) }
        val code = (f["code"] as? String).orEmpty().trim()
        if (code.isNotEmpty()) for (i in 0 until a.length()) { val x = a.optJSONObject(i); if (x != null && x.optString("code") == code && x.optString("id") != id) throw CloudException("رمز الحضور مستخدم لموظف آخر.") }
        var o: JSONObject? = null
        if (id != null) for (i in 0 until a.length()) { val x = a.optJSONObject(i); if (x?.optString("id") == id) o = x }
        if (o == null) { o = JSONObject().put("id", "emp_" + System.currentTimeMillis().toString(36)).put("hireDate", todayStr()).put("docs", JSONArray()); a.put(o) }
        for ((k, v) in f) if (v is String && v.isEmpty() && k != "name") o.remove(k) else o.put(k, v)
    }

    suspend fun deleteEmp(s: Session, id: String) = editAcc(s) { acc ->
        val old = acc.optJSONArray("employees") ?: JSONArray(); val na = JSONArray()
        for (i in 0 until old.length()) { val x = old.optJSONObject(i); if (x?.optString("id") != id) na.put(old.get(i)) }
        acc.put("employees", na)
    }

    private fun toMin(t: String): Int = try { val p = t.split(":"); p[0].toInt() * 60 + p[1].toInt() } catch (e: Exception) { 0 }

    /** تسجيل حضور/انصراف (نفس punch في الويب): أول مرة في اليوم حضور، والثانية انصراف. */
    suspend fun punch(s: Session, code: String): String {
        var result = ""
        editAcc(s) { acc ->
            val emp = list(acc, "employees").firstOrNull { it.optBoolean("active", true) && it.optString("code").isNotEmpty() && it.optString("code") == code.trim() }
                ?: throw CloudException("رمز غير معروف.")
            val recs = acc.optJSONArray("attendance") ?: JSONArray().also { acc.put("attendance", it) }
            val date = todayStr(); val time = SimpleDateFormat("HH:mm", Locale.US).format(Date())
            var ex: JSONObject? = null
            for (i in 0 until recs.length()) { val r = recs.optJSONObject(i); if (r != null && r.optString("empId") == emp.optString("id") && r.optString("date") == date) ex = r }
            val name = emp.optString("name")
            if (ex == null || (ex.optString("inAt").isEmpty() && ex.optString("outAt").isEmpty())) {
                val st = emp.optString("shiftStart")
                val late = if (st.isEmpty()) 0 else Math.max(0, toMin(time) - toMin(st) - emp.optInt("graceMin", 0))
                if (ex == null) { ex = JSONObject().put("id", "at_" + System.currentTimeMillis().toString(36) + emp.optString("id").takeLast(3)).put("empId", emp.optString("id")).put("date", date); recs.put(ex) }
                ex.put("inAt", time).put("lateMin", late).put("method", "code").put("absent", false)
                result = "أهلاً $name — تم تسجيل الحضور $time" + if (late > 0) " (تأخير $late د)" else ""
            } else if (ex.optString("outAt").isEmpty()) {
                ex.put("outAt", time); result = "إلى اللقاء $name — تم تسجيل الانصراف $time"
            } else throw CloudException("$name: سجّلت الحضور والانصراف اليوم مسبقاً")
        }
        return result
    }
}

@Composable
fun RepsScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val st = sm?.settingsRaw ?: JSONObject()
    val reps = list(st, "salesReps")
    var editing by remember { mutableStateOf<JSONObject?>(null) }
    var adding by remember { mutableStateOf(false) }
    var settle by remember { mutableStateOf<Pair<JSONObject, RepEarn>?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("المندوبون", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            FilledTonalButton(onClick = { adding = true }, shape = RoundedCornerShape(14.dp)) { Icon(Icons.Filled.Add, null); Spacer(Modifier.size(4.dp)); Text("مندوب") }
        }
        if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
        if (reps.isEmpty()) Text("لا يوجد مندوبون بعد.", color = cs.onSurfaceVariant, fontSize = 13.sp)
        reps.forEach { r ->
            val e = StaffRepo.earnings(r, sm?.invoicesList ?: emptyList())
            val type = COMM_TYPES.firstOrNull { it.first == r.optString("commissionType") }?.second ?: "% من الربح"
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.surface).clickable { editing = r }.padding(14.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row {
                    Text(r.optString("name") + (if (!r.optBoolean("isActive", true)) " (موقوف)" else ""), Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    Text(sm2(e.commission) + " د.ع", fontWeight = FontWeight.Bold, color = cs.primary)
                }
                Text("العمولة: " + r.optDouble("commissionRate", 0.0).let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } + " · " + type, fontSize = 12.sp, color = cs.onSurfaceVariant)
                Text("منذ آخر تصفية: ${e.invoices} قائمة · ${sm2(e.qty)} قطعة · مبيعات ${sm2(e.sales)}" + (if (e.since.isNotEmpty()) " · آخر تصفية " + localTime(e.since).take(10) else ""), fontSize = 12.sp, color = cs.onSurfaceVariant)
                if (e.commission > 0 || e.invoices > 0) TextButton(onClick = { settle = r to e }) { Text("تصفية ودفع الأرباح") }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
    if (adding || editing != null) {
        val r = editing
        var name by remember { mutableStateOf(r?.optString("name") ?: "") }
        var phone by remember { mutableStateOf(r?.optString("phone") ?: "") }
        var type by remember { mutableStateOf(r?.optString("commissionType")?.ifEmpty { null } ?: st.optString("repCommissionDefaultType").ifEmpty { "percentage_profit" }) }
        var rate by remember { mutableStateOf(r?.optDouble("commissionRate", 0.0)?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } ?: "") }
        var show by remember { mutableStateOf(r?.optBoolean("showOnInvoice", true) ?: true) }
        var active by remember { mutableStateOf(r?.optBoolean("isActive", true) ?: true) }
        var busy by remember { mutableStateOf(false) }
        val close = { adding = false; editing = null }
        AlertDialog(
            onDismissRequest = { if (!busy) close() },
            title = { Text(if (r == null) "مندوب جديد" else "تعديل المندوب", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("الاسم") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(phone, { phone = it }, label = { Text("الهاتف") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
                    Text("نوع العمولة", fontSize = 12.sp, color = cs.onSurfaceVariant)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { COMM_TYPES.forEach { (k, l) -> FilterChip(selected = type == k, onClick = { type = k }, label = { Text(l, fontSize = 11.sp) }) } }
                    OutlinedTextField(rate, { rate = it }, label = { Text(if (type.startsWith("fixed")) "المبلغ" else "النسبة %") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                    Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(checked = show, onCheckedChange = { show = it }); Text("يظهر اسمه على القائمة", fontSize = 13.sp) }
                    Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(checked = active, onCheckedChange = { active = it }); Text("فعّال", fontSize = 13.sp) }
                    if (r != null) TextButton(onClick = { busy = true; scope.launch { try { StaffRepo.deleteRep(session, r.optString("id")); close(); onChanged() } catch (x: Exception) { err = x.msg }; busy = false } }) { Text("حذف المندوب", color = cs.error) }
                }
            },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        try { StaffRepo.saveRep(session, r?.optString("id"), name, phone, type, rate.replace(",", "").toDoubleOrNull() ?: 0.0, show, active); close(); onChanged() }
                        catch (x: Exception) { err = x.msg }
                        busy = false
                    }
                }) { Text("حفظ") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = close) { Text("إلغاء") } },
        )
    }
    settle?.let { (r, e) ->
        var busy by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { if (!busy) settle = null },
            title = { Text("تصفية أرباح ${r.optString("name")}", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = { Text("دفع ${sm2(e.commission)} د.ع للمندوب عن ${e.invoices} قائمة، وتصفير رصيده؟", fontSize = 14.sp) },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch { try { StaffRepo.settleRep(session, r.optString("id"), e); settle = null; onChanged() } catch (x: Exception) { err = x.msg; settle = null }; busy = false }
                }) { Text("تأكيد الدفع") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = { settle = null }) { Text("إلغاء") } },
        )
    }
}

@Composable
fun EmployeesScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit) {
    var photos by remember { mutableStateOf(false) }
    var keyScr by remember { mutableStateOf(false) }
    if (keyScr) StaffKeyScreen(session, sm, onBack = { keyScr = false })
    else if (photos) AttendancePhotosScreen(session, sm, onBack = { photos = false }) else EmployeesMain(session, sm, onBack, onChanged, onPhotos = { photos = true }, onKey = { keyScr = true })
}

@Composable
private fun EmployeesMain(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit, onPhotos: () -> Unit, onKey: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val acc = sm?.settingsRaw?.optJSONObject("accounting")
    val emps = list(acc, "employees")
    val recs = list(acc, "attendance")
    val month = todayStr().take(7)
    var code by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var editing by remember { mutableStateOf<JSONObject?>(null) }
    var adding by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("الموظفون والحضور", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            FilledTonalButton(onClick = { adding = true }, shape = RoundedCornerShape(14.dp)) { Icon(Icons.Filled.Add, null); Spacer(Modifier.size(4.dp)); Text("موظف") }
        }
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(cs.primaryContainer).padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("تسجيل حضور / انصراف", fontWeight = FontWeight.Bold, color = cs.onPrimaryContainer)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(code, { code = it }, label = { Text("الرمز السري للموظف") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword), modifier = Modifier.weight(1f))
                Button(onClick = {
                    val c = code; code = ""
                    scope.launch { msg = try { true to StaffRepo.punch(session, c).also { onChanged() } } catch (x: Exception) { false to (x.msg) } }
                }, shape = RoundedCornerShape(14.dp)) { Text("تسجيل") }
            }
            msg?.let { Text(it.second, color = if (it.first) cs.primary else cs.error, fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
        }
        FilledTonalButton(onClick = onPhotos, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text("📷 سجل الحضور بالصور (استلام من الكمبيوتر)") }
        FilledTonalButton(onClick = onKey, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text("🔑 مفتاح برنامج التسجيل (QR)") }
        Text("إحصاء هذا الشهر ($month)", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
        if (emps.isEmpty()) Text("لا يوجد موظفون بعد.", color = cs.onSurfaceVariant, fontSize = 13.sp)
        emps.forEach { e ->
            val rs = recs.filter { it.optString("empId") == e.optString("id") && it.optString("date").startsWith(month) }
            val present = rs.count { it.optString("inAt").isNotEmpty() && !it.optBoolean("absent", false) }
            val absent = rs.count { it.optBoolean("absent", false) }
            val late = rs.count { it.optInt("lateMin", 0) > 0 }; val lateMin = rs.sumOf { it.optInt("lateMin", 0) }
            val today = recs.firstOrNull { it.optString("empId") == e.optString("id") && it.optString("date") == todayStr() }
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).clickable { editing = e }.padding(12.dp)) {
                Row {
                    Text(e.optString("name") + (if (!e.optBoolean("active", true)) " (موقوف)" else ""), Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Text("الراتب " + sm2(e.optDouble("salary", 0.0)), fontSize = 12.sp, color = cs.onSurfaceVariant)
                }
                if (e.optString("role").isNotEmpty()) Text(e.optString("role"), fontSize = 12.sp, color = cs.onSurfaceVariant)
                Text("حضور $present · غياب $absent · تأخير $late مرة ($lateMin د)", fontSize = 12.sp)
                Text("اليوم: " + when { today == null -> "لم يسجّل"; today.optString("outAt").isNotEmpty() -> "حضر ${today.optString("inAt")} وانصرف ${today.optString("outAt")}"; else -> "حضر ${today.optString("inAt")}" }, fontSize = 12.sp, color = cs.primary)
            }
        }
        Text("الصور والمستمسكات وبصمة الوجه والمكافآت والرواتب تُدار من تطبيق الويب.", fontSize = 11.sp, color = cs.onSurfaceVariant)
        Spacer(Modifier.height(24.dp))
    }
    if (adding || editing != null) {
        val e = editing
        var name by remember { mutableStateOf(e?.optString("name") ?: "") }
        var role by remember { mutableStateOf(e?.optString("role") ?: "") }
        var salary by remember { mutableStateOf(e?.optDouble("salary", 0.0)?.let { if (it == 0.0) "" else Math.round(it).toString() } ?: "") }
        var phone by remember { mutableStateOf(e?.optString("phone") ?: "") }
        var ecode by remember { mutableStateOf(e?.optString("code") ?: "") }
        var start by remember { mutableStateOf(e?.optString("shiftStart")?.ifEmpty { null } ?: "09:00") }
        var grace by remember { mutableStateOf((e?.optInt("graceMin", 10) ?: 10).toString()) }
        var active by remember { mutableStateOf(e?.optBoolean("active", true) ?: true) }
        var busy by remember { mutableStateOf(false) }
        var er by remember { mutableStateOf<String?>(null) }
        val close = { adding = false; editing = null }
        AlertDialog(
            onDismissRequest = { if (!busy) close() },
            title = { Text(if (e == null) "موظف جديد" else "تعديل الموظف", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("الاسم") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(role, { role = it }, label = { Text("الوظيفة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(salary, { salary = it }, label = { Text("الراتب الشهري") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(phone, { phone = it }, label = { Text("الهاتف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(ecode, { ecode = it }, label = { Text("رمز الحضور السري") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(start, { start = it }, label = { Text("بدء الدوام") }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(grace, { grace = it }, label = { Text("سماح (د)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(checked = active, onCheckedChange = { active = it }); Text("فعّال", fontSize = 13.sp) }
                    if (er != null) Text(er!!, color = cs.error, fontSize = 12.sp)
                    if (e != null) TextButton(onClick = { busy = true; scope.launch { try { StaffRepo.deleteEmp(session, e.optString("id")); close(); onChanged() } catch (x: Exception) { er = x.msg }; busy = false } }) { Text("حذف الموظف", color = cs.error) }
                }
            },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    if (name.isBlank()) { er = "اكتب اسم الموظف."; return@TextButton }
                    busy = true
                    scope.launch {
                        try {
                            StaffRepo.saveEmp(session, e?.optString("id"), mapOf("name" to name.trim(), "role" to role.trim(), "salary" to (salary.replace(",", "").toDoubleOrNull() ?: 0.0),
                                "phone" to phone.trim(), "code" to ecode.trim(), "shiftStart" to start.trim(), "graceMin" to (grace.toIntOrNull() ?: 0), "active" to active))
                            close(); onChanged()
                        } catch (x: Exception) { er = x.msg }
                        busy = false
                    }
                }) { Text("حفظ") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = close) { Text("إلغاء") } },
        )
    }
}
