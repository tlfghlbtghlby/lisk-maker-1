package com.mufakir.nativeapp

import android.content.Context
import android.os.Build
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

data class Preset(val id: String, val name: String, val code: String, val cashier: String)

data class ShiftInfo(
    val id: String, val number: Int, val name: String, val active: Boolean, val start: String, val end: String,
    val openedBy: String, val closedBy: String, val startingCash: Double, val invoicesCount: Int,
    val sales: Double, val paid: Double, val remaining: Double, val profit: Double, val debtCollected: Double,
    val expectedCash: Double, val notes: String, val device: String, val startIso: String,
)

/** الشفت المفتوح على هذا الجهاز (كما يحفظه تطبيق الويب لكل جهاز). */
object ShiftPrefs {
    private const val P = "mufakir_shift"
    fun get(ctx: Context, uid: String): String? = ctx.getSharedPreferences(P, 0).getString("active_$uid", null)
    fun set(ctx: Context, uid: String, id: String?) {
        val e = ctx.getSharedPreferences(P, 0).edit()
        if (id == null) e.remove("active_$uid") else e.putString("active_$uid", id)
        e.apply()
    }
    fun deviceId(ctx: Context): String {
        val sp = ctx.getSharedPreferences(P, 0)
        return sp.getString("device", null) ?: ("dev_" + System.currentTimeMillis().toString(36)).also { sp.edit().putString("device", it).apply() }
    }
}

object ShiftRepo {
    private fun fm(v: Double) = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

    fun parsePresets(settings: JSONObject): List<Preset> {
        val a = settings.optJSONArray("presetShifts") ?: return emptyList()
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map {
            Preset(it.optString("id"), it.optString("name"), it.optString("code"), it.optString("cashierName"))
        }
    }

    private fun expenses(settings: JSONObject, shiftId: String): Double {
        val a = settings.optJSONArray("expenses") ?: return 0.0
        var t = 0.0
        for (i in 0 until a.length()) {
            val e = a.optJSONObject(i) ?: continue
            if (e.optString("shiftId") == shiftId && e.optBoolean("fromCash", true)) t += e.optDouble("amount", 0.0)
        }
        return t
    }

    fun parseShifts(arr: JSONArray, settings: JSONObject): List<ShiftInfo> =
        (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map { o ->
            val id = o.optString("id")
            val start = o.optDouble("startingCash", 0.0)
            val paid = o.optDouble("totalPaid", 0.0)
            val exp = start + paid - o.optDouble("ePayTotal", 0.0) + o.optDouble("debtCollected", 0.0) + o.optDouble("incomeCash", 0.0) - expenses(settings, id)
            ShiftInfo(
                id, o.optInt("shiftNumber", 0), o.optString("presetShiftName"), o.optString("status") == "active",
                localTime(o.optString("startTime")), if (o.has("endTime")) localTime(o.optString("endTime")) else "",
                o.optJSONObject("openedBy")?.optString("name") ?: "", o.optJSONObject("closedBy")?.optString("name") ?: "",
                start, o.optInt("invoicesCount", 0), o.optDouble("totalSales", 0.0), paid, o.optDouble("totalRemaining", 0.0),
                o.optDouble("totalProfit", 0.0), o.optDouble("debtCollected", 0.0), exp, o.optString("notes"), o.optString("deviceName"),
                o.optString("startTime"),
            )
        }.sortedByDescending { it.number }

    /** فتح شفت: يتحقق من رمز الشفت المعدّ (أو كلمة مرور الحساب) ثم ينشئه بنفس حقول تطبيق الويب. */
    suspend fun start(ctx: Context, s: Session, p: Preset, code: String, startingCash: Double, notes: String): String {
        val entered = code.trim()
        var ok = entered.isNotEmpty() && entered == p.code.trim()
        if (!ok && entered.isNotEmpty()) {
            val u = Cloud.getOwnAccount(s.uid, s.pwHash)
            ok = u != null && Passwords.check(u, entered)
        }
        if (!ok) throw CloudException("الرمز السري الخاص بالشفت (${p.name}) غير صحيح.")
        val tx = Tx(s).init()
        val all: JSONArray = if (tx.delta) Cloud.getRows(tx.cfg, "r_shifts")
            else (Cloud.getDoc(tx.cfg, "stores", "store_${s.uid}")?.optJSONArray("shifts") ?: JSONArray())
        var mx = 0
        for (i in 0 until all.length()) mx = Math.max(mx, all.optJSONObject(i)?.optInt("shiftNumber", 0) ?: 0)
        val iso = isoNow()
        val id = "shift_" + System.currentTimeMillis() + "_" + (1000..9999).random().toString(36)
        val cashier = p.cashier.trim().ifEmpty { s.displayName.ifEmpty { s.storeName.ifEmpty { "الكاشير" } } }
        val sh = JSONObject().put("id", id).put("shiftNumber", mx + 1).put("startTime", iso).put("status", "active")
            .put("storeUid", s.uid).put("storeId", s.uid)
            .put("openedBy", JSONObject().put("uid", s.uid).put("name", cashier).put("role", s.role))
            .put("operatorId", s.uid).put("startingCash", startingCash)
            .put("invoicesCount", 0).put("invoicesIds", JSONArray()).put("totalSales", 0).put("totalPaid", 0)
            .put("totalRemaining", 0).put("totalCost", 0).put("totalProfit", 0).put("itemsSold", JSONArray())
            .put("presetShiftId", p.id).put("presetShiftName", p.name).put("deviceId", ShiftPrefs.deviceId(ctx))
            .put("deviceName", "أندرويد " + Build.MANUFACTURER + " " + Build.MODEL).put("deviceType", "mobile")
            .put("notes", notes.trim()).put("createdAt", iso)
        tx.add("shifts", sh)
        tx.commit()
        ShiftPrefs.set(ctx, s.uid, id)
        val st = tx.settings()
        Tg.notify(s, st, "shiftStarted", listOf(Tg.head(s, "▶️ <b>بدء شفت</b>"), "الشفت: ${Tg.e(p.name)} (رقم ${mx + 1})",
            "🧑‍💼 فتحه: ${Tg.e(cashier)}", "📱 الجهاز: ${Tg.e(sh.optString("deviceName"))}", if (notes.isNotBlank()) "📝 ${Tg.e(notes.trim())}" else "")
            .filter { it.isNotEmpty() }.joinToString("\n"), null, null)
        return id
    }

    /** إغلاق شفت: يحسب الإحصاءات من القوائم والدفعات الحالية (نفس getShiftStats في الويب). */
    suspend fun end(ctx: Context, s: Session, shiftId: String, notes: String) {
        val tx = Tx(s).init()
        val sh = tx.find("shifts", shiftId) ?: throw CloudException("الشفت غير موجود.")
        if (sh.optString("status") != "active") { ShiftPrefs.set(ctx, s.uid, null); throw CloudException("هذا الشفت مغلق مسبقاً.") }
        val cfg = tx.cfg
        val doc = if (tx.delta) null else Cloud.getDoc(cfg, "stores", "store_${s.uid}")
        val invs = if (tx.delta) Cloud.getRows(cfg, "r_invoices") else (doc?.optJSONArray("invoices") ?: JSONArray())
        val pays = if (tx.delta) Cloud.getRows(cfg, "r_payments") else (doc?.optJSONArray("payments") ?: JSONArray())
        val settings = tx.settings()
        val iso = isoNow()
        val t0 = isoMillis(sh.optString("startTime")); val t1 = System.currentTimeMillis()
        var sales = 0.0; var paid = 0.0; var rem = 0.0; var cost = 0.0; var profit = 0.0; var count = 0
        var debtCollected = 0.0; var ePay = 0.0
        val ids = JSONArray()
        val items = LinkedHashMap<String, JSONObject>()
        for (i in 0 until invs.length()) {
            val v = invs.optJSONObject(i) ?: continue
            val sid = v.optString("shiftId")
            val inShift = if (sid.isNotEmpty()) sid == shiftId else { val t = isoMillis(v.optString("date")); t in t0..t1 }
            if (!inShift) continue
            ids.put(v.optString("id"))
            if (v.optString("status") == "returned") continue
            count++
            val tot = v.optDouble("total", 0.0)
            sales += tot; paid += v.optDouble("paidAmount", 0.0); rem += v.optDouble("remainingAmount", 0.0)
            cost += v.optDouble("totalCost", 0.0); profit += if (v.has("netProfit")) v.optDouble("netProfit", 0.0) else tot - v.optDouble("totalCost", 0.0)
            debtCollected += v.optDouble("extraPaid", 0.0)
            if (v.optJSONObject("paymentMethod") != null) ePay += v.optDouble("paidAmount", 0.0)
            val its = v.optJSONArray("items") ?: JSONArray()
            for (k in 0 until its.length()) {
                val it = its.optJSONObject(k) ?: continue
                val net = Math.max(0.0, it.optDouble("quantity", 0.0) - it.optDouble("returnedQuantity", 0.0))
                if (net <= 0) continue
                val key = it.optString("productId").ifEmpty { it.optString("code").ifEmpty { it.optString("productName", "unknown") } }
                val up = it.optDouble("unitPrice", 0.0); val cp = it.optDouble("costPrice", 0.0)
                val mult = if (!it.optBoolean("isWeighted", false) && it.optString("unitType") == "carton") Math.max(1.0, it.optDouble("piecesPerCarton", 1.0)) else 1.0
                val ex = items[key]
                if (ex != null) {
                    ex.put("quantity", ex.optDouble("quantity") + net * mult).put("totalSales", ex.optDouble("totalSales") + up * net)
                        .put("totalCost", ex.optDouble("totalCost") + cp * net).put("totalProfit", ex.optDouble("totalProfit") + (up - cp) * net)
                } else items[key] = JSONObject().put("productId", it.optString("productId").ifEmpty { key })
                    .put("productName", it.optString("productName", it.optString("name", "مادة"))).put("code", it.optString("code"))
                    .put("unit", if (mult > 1) "قطعة" else it.optString("unit", "قطعة")).put("quantity", net * mult).put("unitPrice", up).put("costPrice", cp)
                    .put("totalSales", up * net).put("totalCost", cp * net).put("totalProfit", (up - cp) * net)
            }
        }
        for (i in 0 until pays.length()) {
            val p = pays.optJSONObject(i) ?: continue
            if (p.optBoolean("voided", false)) continue
            val t = isoMillis(p.optString("date"))
            if (t in t0..t1) debtCollected += p.optDouble("amount", 0.0)
        }
        var incomeCash = 0.0; var incomeTotal = 0.0; var incomeProfit = 0.0
        val incs = settings.optJSONArray("incomes")
        if (incs != null) for (i in 0 until incs.length()) {
            val e = incs.optJSONObject(i) ?: continue
            if (e.optString("shiftId") != shiftId) continue
            val a = e.optDouble("amount", 0.0)
            incomeTotal += a
            if (e.optBoolean("toCash", true)) incomeCash += a
            incomeProfit += when (e.optString("profitMode")) { "full" -> Math.max(0.0, a); "partial" -> Math.max(0.0, Math.min(a, e.optDouble("profitAmount", 0.0))); else -> 0.0 }
        }
        val sortedItems = JSONArray(); items.values.sortedByDescending { it.optDouble("totalSales") }.forEach { sortedItems.put(it) }
        sh.put("storeUid", s.uid).put("storeId", s.uid).put("endTime", iso).put("status", "closed")
            .put("closedBy", JSONObject().put("uid", s.uid).put("name", s.displayName.ifEmpty { s.storeName }).put("role", s.role))
            .put("invoicesCount", count).put("invoicesIds", ids).put("totalSales", sales).put("totalPaid", paid)
            .put("debtCollected", debtCollected).put("ePayTotal", ePay).put("ePayBreakdown", JSONArray())
            .put("incomeCash", incomeCash).put("incomeTotal", incomeTotal).put("incomeProfit", incomeProfit)
            .put("totalRemaining", rem).put("totalCost", cost).put("totalProfit", profit).put("itemsSold", sortedItems)
        if (notes.isNotBlank()) sh.put("notes", notes.trim())
        tx.touch("shifts", sh)
        tx.commit()
        Audit.log(s, "إغلاق شفت", "فتحه " + sh.optJSONObject("openedBy")?.optString("name").orEmpty().ifEmpty { "—" } + (if (notes.isNotBlank()) " · " + notes.trim() else ""))
        ShiftPrefs.set(ctx, s.uid, null)
        val cu = settings.optString("currency", "د.ع").ifEmpty { "د.ع" }
        val incProfit = settings.optJSONObject("telegram")?.optBoolean("includeProfit", true) != false
        Tg.notify(s, settings, "shiftEnded", listOf(Tg.head(s, "⏹️ <b>إنهاء شفت</b>"),
            "الشفت: ${Tg.e(sh.optString("presetShiftName"))} (رقم ${sh.optInt("shiftNumber")})",
            "عدد القوائم: $count", "إجمالي المبيعات: <b>${fm(sales)} $cu</b>", "الواصل: ${fm(paid)} | المتبقي (دين): ${fm(rem)}",
            if (incProfit) "📈 الربح: ${fm(profit)} $cu" else "", if (notes.isNotBlank()) "📝 ${Tg.e(notes.trim())}" else "")
            .filter { it.isNotEmpty() }.joinToString("\n"), null, null)
    }
}

private fun mm(v: Double): String = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

@Composable
fun ShiftsScreen(session: Session, sm: StoreSummary?, activeId: String?, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val shifts = sm?.shiftsList ?: emptyList()
    val presets = sm?.presets ?: emptyList()
    val active = shifts.firstOrNull { it.id == activeId && it.active }
    var opening by remember { mutableStateOf(false) }
    var closing by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    var showItems by remember { mutableStateOf<ShiftInfo?>(null) }

    // إحصاءات حيّة للشفت المفتوح من القوائم والدفعات المحمّلة
    val live = remember(sm, active) {
        if (active == null || sm == null) null else {
            val invs = sm.invoicesList.filter { it.status != "returned" && (it.shiftId == active.id || (it.shiftId.isEmpty() && it.date >= active.start)) }
            val debt = sm.paymentsList.filter { !it.voided && it.date >= active.start }.sumOf { it.amount }
            listOf(invs.size.toDouble(), invs.sumOf { it.total }, invs.sumOf { it.paid }, invs.sumOf { it.remaining }, invs.sumOf { it.profit }, debt)
        }
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("الشفتات", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        if (!session.shiftsOn) {
            Text("ميزة الشفتات معطّلة لهذا المتجر من قبل الإدارة.", color = cs.error, fontSize = 13.sp, modifier = Modifier.padding(vertical = 12.dp))
            return@Column
        }
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(if (active != null) cs.primaryContainer else cs.surface).padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (active == null) {
                Text("لا يوجد شفت مفتوح على هذا الجهاز", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
                Text("القوائم التي تُباع بدون شفت لا تدخل إحصاءات الشفتات.", fontSize = 12.sp, color = cs.onSurfaceVariant)
                Button(onClick = { opening = true; err = null }, enabled = !busy, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text("فتح شفت") }
            } else {
                val l = live ?: listOf(0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
                val fg = cs.onPrimaryContainer
                Text("${active.name} · رقم ${active.number}", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = fg)
                Text("فتحه ${active.openedBy} · منذ ${active.start}", fontSize = 12.sp, color = fg)
                Text("القوائم: ${l[0].toInt()} · المبيعات: ${mm(l[1])} د.ع", fontSize = 13.sp, color = fg)
                Text("الواصل: ${mm(l[2])} · الدين: ${mm(l[3])}" + (if (LocalPerms.current.can("canViewCostPrice")) " · الربح: ${mm(l[4])}" else ""), fontSize = 12.sp, color = fg)
                Text("ديون مستلمة: ${mm(l[5])}", fontSize = 12.sp, color = fg)
                Text("النقد المتوقع تقريباً: ${mm(active.startingCash + l[2] + l[5])} د.ع", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = fg)
                OutlinedButton(onClick = { closing = true; err = null }, enabled = !busy, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text("إغلاق الشفت") }
            }
            if (err != null && !opening && !closing) Text(err!!, color = cs.error, fontSize = 12.sp)
        }
        Spacer(Modifier.height(12.dp))
        Text("سجل الشفتات", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
        Spacer(Modifier.height(6.dp))
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(shifts.filter { !it.active }.take(100), key = { it.id }) { sh ->
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp)) {
                    Row {
                        Text("${sh.name} · رقم ${sh.number}", Modifier.weight(1f), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface)
                        Text(mm(sh.sales), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
                    }
                    Text("${sh.start} ← ${sh.end}", fontSize = 11.sp, color = cs.onSurfaceVariant)
                    Text("القوائم ${sh.invoicesCount} · الواصل ${mm(sh.paid)} · الدين ${mm(sh.remaining)}" + (if (LocalPerms.current.can("canViewCostPrice")) " · الربح ${mm(sh.profit)}" else ""), fontSize = 11.sp, color = cs.onSurfaceVariant)
                    Text("النقد المتوقع: ${mm(sh.expectedCash)} · فتحه ${sh.openedBy}" + (if (sh.closedBy.isNotEmpty()) " · أغلقه ${sh.closedBy}" else ""), fontSize = 11.sp, color = cs.onSurfaceVariant)
                }
            }
            shifts.filter { it.active && it.id != activeId }.forEach { o ->
                item(key = "o" + o.id) {
                    Text("شفت مفتوح على جهاز آخر: ${o.name} رقم ${o.number} (${o.device})", fontSize = 11.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(4.dp))
                }
            }
        }
    }

    if (opening) {
        var sel by remember { mutableStateOf(presets.firstOrNull()) }
        var code by remember { mutableStateOf("") }
        var cash by remember { mutableStateOf("") }
        var notes by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { if (!busy) opening = false },
            title = { Text("فتح شفت", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (presets.isEmpty()) Text("لا توجد شفتات معدّة. أضفها من تطبيق الويب: الإعدادات ← الشفتات.", fontSize = 13.sp, color = cs.error)
                    presets.forEach { p -> FilterChip(selected = sel?.id == p.id, onClick = { sel = p }, label = { Text(p.name + (if (p.cashier.isNotEmpty()) " · " + p.cashier else "")) }) }
                    OutlinedTextField(code, { code = it }, label = { Text("الرمز السري للشفت") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(cash, { cash = it }, label = { Text("النقد في الدرج عند البداية") }, singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظة (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
                }
            },
            confirmButton = {
                TextButton(enabled = !busy && sel != null, onClick = {
                    val p = sel ?: return@TextButton
                    busy = true; err = null
                    scope.launch {
                        try { ShiftRepo.start(ctx, session, p, code, cash.replace(",", "").toDoubleOrNull() ?: 0.0, notes); opening = false; onChanged() }
                        catch (e: Exception) { err = e.msg }
                        busy = false
                    }
                }) { Text(if (busy) "جارٍ الفتح…" else "فتح") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = { opening = false }) { Text("إلغاء") } },
        )
    }
    if (closing && active != null) {
        var notes by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { if (!busy) closing = false },
            title = { Text("إغلاق الشفت", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("سيُحسب ملخص الشفت النهائي من القوائم والدفعات ويُحفظ في السحابة.", fontSize = 13.sp)
                    OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظة الإغلاق (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
                }
            },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    busy = true; err = null
                    scope.launch {
                        try { ShiftRepo.end(ctx, session, active.id, notes); closing = false; onChanged() }
                        catch (e: Exception) { err = e.msg; onChanged() }
                        busy = false
                    }
                }) { Text(if (busy) "جارٍ الإغلاق…" else "إغلاق") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = { closing = false }) { Text("إلغاء") } },
        )
    }
}
