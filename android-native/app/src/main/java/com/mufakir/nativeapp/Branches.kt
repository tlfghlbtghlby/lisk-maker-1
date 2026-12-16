package com.mufakir.nativeapp

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Calendar

data class Br(val uid: String, val name: String, val perm: String, val active: Boolean, val expired: Boolean, val cloud: CloudCfg?)
data class BrSum(val count: Int, val sales: Double, val cost: Double, val profit: Double)
data class BrReq(val id: String, val type: String, val from: String, val to: String, val payload: JSONObject, val status: String)
data class LedgerE(val id: String, val from: String, val to: String, val amount: Double, val note: String, val at: String, val voided: Boolean)

private val PERIODS = listOf("today" to "اليوم", "week" to "آخر 7 أيام", "month" to "هذا الشهر", "year" to "هذه السنة", "all" to "الكل")

/** الفروع والمخازن: نفس دالة الربط في الخادم التي يستعملها الويب؛ الهوية هوية هذا الحساب. */
object BranchApi {
    private suspend fun call(s: Session, op: String, extra: JSONObject = JSONObject()): JSONObject {
        if (s.pwHash.isEmpty()) throw CloudException("سجّل الدخول من جديد ثم أعد المحاولة.")
        val main = CloudCfg.MAIN
        val body = JSONObject(extra.toString()).put("op", op).put("uid", s.uid).put("passwordHash", s.pwHash)
        val (code, txt) = try { Cloud.postJsonText(main.url + "/functions/v1/branch-link", main.key, body) } catch (e: java.io.IOException) { throw CloudException("تعذّر الاتصال. تحقق من الإنترنت.") }
        val j = try { JSONObject(txt) } catch (e: Exception) { JSONObject() }
        if (code !in 200..299 || !j.optBoolean("ok")) throw CloudException(j.optString("message").ifEmpty { if (code == 403) "تعذّر التحقق من حسابك." else "تعذّر إكمال الطلب، حاول لاحقاً." })
        return j
    }

    private fun parse(o: JSONObject): Br {
        val c = o.optJSONObject("cloud")
        return Br(o.optString("uid"), o.optString("name"), o.optString("perm", "full"), o.optBoolean("isActive", true), o.optBoolean("expired", false),
            if (c != null && c.optString("url").isNotEmpty()) CloudCfg(c.getString("url").trimEnd('/'), c.optString("anonKey"), c.optBoolean("delta", false)) else null)
    }

    suspend fun list(s: Session): Pair<List<Br>, List<String>> {
        val j = call(s, "list")
        val a = j.optJSONArray("branches") ?: JSONArray()
        val r = j.optJSONArray("removed") ?: JSONArray()
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { parse(it) } to (0 until r.length()).map { r.optString(it) }
    }
    suspend fun add(s: Session, ident: String, pass: String, perm: String) { call(s, "add", JSONObject().put("identifier", ident).put("password", pass).put("perm", perm)) }
    suspend fun remove(s: Session, uid: String) { call(s, "remove", JSONObject().put("branchUid", uid)) }

    private fun periodStart(p: String): Long? {
        val c = Calendar.getInstance(); c.set(Calendar.HOUR_OF_DAY, 0); c.set(Calendar.MINUTE, 0); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0)
        return when (p) {
            "today" -> c.timeInMillis
            "week" -> { c.add(Calendar.DAY_OF_YEAR, -6); c.timeInMillis }
            "month" -> { c.set(Calendar.DAY_OF_MONTH, 1); c.timeInMillis }
            "year" -> { c.set(Calendar.DAY_OF_YEAR, 1); c.timeInMillis }
            else -> if (p.startsWith("c:")) dayStartMs(p.split(":").getOrElse(1) { "" }) else null
        }
    }

    private fun periodEnd(p: String): Long? = if (p.startsWith("c:")) dayStartMs(p.split(":").getOrElse(2) { "" }) + 86_400_000L else null

    /** يقرأ قوائم الفرع من سحابته بمفتاح مؤقت يصدره الخادم (قراءة فقط) ويجمع الفترة. */
    suspend fun summary(s: Session, b: Br, period: String): BrSum {
        val j = call(s, "auth", JSONObject().put("branchUid", b.uid))
        val token = j.getJSONObject("session").getString("access_token")
        val cj = j.getJSONObject("cloud")
        val cfg = CloudCfg(cj.getString("url").trimEnd('/'), cj.optString("anonKey"), cj.optBoolean("delta", false))
        val from = periodStart(period)
        val upTo = periodEnd(period)
        val all = ArrayList<JSONObject>()
        fun get(path: String): JSONArray = kotlinx.coroutines.runBlocking(kotlinx.coroutines.Dispatchers.IO) {
            val c = URL(cfg.url + "/rest/v1/" + path).openConnection() as HttpURLConnection
            try {
                c.connectTimeout = 15000; c.readTimeout = 30000
                c.setRequestProperty("apikey", cfg.key); c.setRequestProperty("Authorization", "Bearer $token"); c.setRequestProperty("Accept", "application/json")
                val code = c.responseCode
                val body = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
                if (code !in 200..299) throw CloudException("تعذّر قراءة بيانات الفرع.")
                JSONArray(body)
            } finally { c.disconnect() }
        }
        if (cfg.delta) {
            var off = 0
            while (true) {
                val a = get("documents?select=data&collection=eq.r_invoices&limit=1000&offset=$off")
                for (i in 0 until a.length()) a.optJSONObject(i)?.optJSONObject("data")?.let { all.add(it) }
                if (a.length() < 1000) break
                off += 1000
            }
        } else {
            val a = get("documents?select=data&collection=eq.stores&id=eq." + URLEncoder.encode("store_" + b.uid, "UTF-8"))
            val inv = a.optJSONObject(0)?.optJSONObject("data")?.optJSONArray("invoices")
            if (inv != null) for (i in 0 until inv.length()) inv.optJSONObject(i)?.let { all.add(it) }
        }
        var n = 0; var sales = 0.0; var cost = 0.0; var profit = 0.0
        for (i in all) {
            if (i.optBoolean("_deleted", false)) continue
            val ms = isoMillis(i.optString("date")); if (ms <= 0) continue
            if (from != null && ms < from) continue
            if (upTo != null && ms >= upTo) continue
            n++; sales += i.optDouble("total", 0.0); cost += i.optDouble("totalCost", 0.0); profit += i.optDouble("netProfit", 0.0)
        }
        return BrSum(n, sales, cost, profit)
    }

    // ---- الحسابات الداخلية ----
    suspend fun ledger(s: Session): List<LedgerE> {
        val a = call(s, "ledger_list").optJSONArray("entries") ?: JSONArray()
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { LedgerE(it.optString("id"), it.optString("from"), it.optString("to"), it.optDouble("amount", 0.0), it.optString("note"), it.optString("at"), it.optBoolean("voided", false)) }
    }
    suspend fun ledgerAdd(s: Session, from: String, to: String, amount: Double, note: String) { call(s, "ledger_add", JSONObject().put("from", from).put("to", to).put("amount", amount).put("note", note)) }
    suspend fun ledgerVoid(s: Session, id: String) { call(s, "ledger_void", JSONObject().put("id", id)) }

    // ---- طلبات بين الفروع ----
    private fun reqOf(o: JSONObject) = BrReq(o.optString("id"), o.optString("type"), o.optString("from"), o.optString("to"), o.optJSONObject("payload") ?: JSONObject(), o.optString("status"))
    suspend fun reqAdd(s: Session, type: String, from: String, to: String, payload: JSONObject) { call(s, "req_add", JSONObject().put("type", type).put("from", from).put("to", to).put("payload", payload)) }
    suspend fun reqList(s: Session): List<BrReq> { val a = call(s, "req_list").optJSONArray("requests") ?: JSONArray(); return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { reqOf(it) } }
    suspend fun inbox(s: Session): List<BrReq> { val a = call(s, "inbox").optJSONArray("requests") ?: JSONArray(); return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { reqOf(it) } }
    suspend fun claim(s: Session, id: String): Boolean = call(s, "req_claim", JSONObject().put("id", id)).optJSONObject("request") != null
    suspend fun finish(s: Session, id: String, status: String, result: String = "") { call(s, "req_finish", JSONObject().put("id", id).put("status", status).put("result", result)) }
}

/** وارد المحل: يسدّد الديون تلقائياً، ويحذف من مخزون المرسِل ما أكّده المستلم، ويقبل/يرفض النقل. */
object BranchInbox {
    private const val P = "mufakir_branch_inbox"
    private fun done(ctx: Context): MutableSet<String> = ctx.getSharedPreferences(P, 0).getStringSet("refunded", emptySet())!!.toMutableSet()
    private fun markDone(ctx: Context, id: String) { val d = done(ctx); d.add(id); ctx.getSharedPreferences(P, 0).edit().putStringSet("refunded", d.toList().takeLast(500).toSet()).apply() }
    private fun phoneKey(p: String) = p.filter { it.isDigit() }.takeLast(9)

    suspend fun addStock(s: Session, prods: List<Prod>, lines: JSONArray, sign: Int): Int {
        val tx = Tx(s).init(); val iso = isoNow(); var n = 0
        for (i in 0 until lines.length()) {
            val l = lines.optJSONObject(i) ?: continue
            val qty = l.optDouble("qty", 0.0) * sign
            val m = ListCopy.match(prods, l.optString("code"), l.optString("name"))
            val o = if (m != null) tx.find("products", m.id) else null
            if (o != null) { o.put("stock", Math.max(0.0, Math.round((o.optDouble("stock", 0.0) + qty) * 1000) / 1000.0)).put("updatedAt", iso); tx.touch("products", o); n++ }
            else if (sign > 0) {
                tx.add("products", JSONObject().put("id", "prod_" + System.currentTimeMillis() + "_" + i + "_" + (1000..9999).random()).put("name", l.optString("name")).put("code", l.optString("code"))
                    .put("unit", l.optString("unit").ifEmpty { "قطعة" }).put("costPrice", l.optDouble("costPrice", 0.0)).put("retailPrice", l.optDouble("retailPrice", 0.0))
                    .put("wholesalePrice", l.optDouble("wholesalePrice", 0.0)).put("piecesPerCarton", l.optDouble("piecesPerCarton", 1.0).let { if (it > 0) it else 1.0 })
                    .put("stock", qty).put("ownerUid", s.uid).put("createdAt", iso).put("updatedAt", iso)); n++
            }
        }
        if (n > 0) tx.commit()
        return n
    }

    /** يعالج ما لا يحتاج موافقة (تسديد ديون، خصم المنقول المؤكَّد). يرجع رسائل للعرض + طلبات النقل بانتظار القرار. */
    suspend fun sync(ctx: Context, s: Session, sm: StoreSummary?): Pair<List<String>, List<BrReq>> {
        val msgs = ArrayList<String>()
        val inbox = BranchApi.inbox(s)
        for (r in inbox.filter { it.type == "debt_payment" }) {
            try {
                if (!BranchApi.claim(s, r.id)) continue
                val p = r.payload; val k = phoneKey(p.optString("phone"))
                val c = sm?.customersList?.firstOrNull { k.isNotEmpty() && phoneKey(it.phone) == k } ?: sm?.customersList?.firstOrNull { it.name.isNotEmpty() && it.name == p.optString("customerName") }
                if (c == null) { BranchApi.finish(s, r.id, "rejected", "customer_not_found"); msgs.add("تعذّر تسديد " + p.optString("customerName") + ": لا يوجد زبون مطابق عندك."); continue }
                StoreRepo.recordPayment(s, c, p.optDouble("amount", 0.0), "تسديد عبر فرع " + p.optString("byName"))
                BranchApi.finish(s, r.id, "done"); msgs.add("تم تسجيل تسديد للزبون " + c.name + " (استُلم في " + p.optString("byName") + ").")
            } catch (e: Exception) { /* يُعاد لاحقاً */ }
        }
        val mine = try { BranchApi.reqList(s).filter { it.type == "transfer" && it.from == s.uid && it.status == "done" && it.id !in done(ctx) } } catch (e: Exception) { emptyList() }
        for (r in mine) {
            try { BranchInbox.addStock(s, sm?.items ?: emptyList(), r.payload.optJSONArray("lines") ?: JSONArray(), -1); markDone(ctx, r.id); msgs.add("أكّد المستلم نقل المخزون وحُذفت الكميات من مخزونك.") } catch (e: Exception) { }
        }
        return msgs to inbox.filter { it.type == "transfer" }
    }
}

private fun m(v: Double) = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

@Composable
fun BranchesScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf<List<Br>?>(null) }
    val sums = remember { mutableStateMapOf<String, BrSum?>() }
    val errs = remember { mutableStateMapOf<String, String>() }
    val periods = remember { mutableStateMapOf<String, String>() }
    var transfers by remember { mutableStateOf<List<BrReq>>(emptyList()) }
    var notes by remember { mutableStateOf<List<String>>(emptyList()) }
    var msg by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var showTransfer by remember { mutableStateOf(false) }
    var showAdd by remember { mutableStateOf(false) }
    var ledger by remember { mutableStateOf<List<LedgerE>>(emptyList()) }
    var showLedgerAdd by remember { mutableStateOf(false) }
    var tick by remember { mutableStateOf(0) }
    val cur = sm?.settingsRaw?.optString("currency", "د.ع")?.ifEmpty { "د.ع" } ?: "د.ع"
    val showInternal = sm?.settingsRaw?.optBoolean("showInternalAccounts", false) == true

    fun loadSum(b: Br) {
        if (!b.active || b.expired || b.cloud == null) { errs[b.uid] = if (!b.active) "الحساب معطّل" else if (b.expired) "الاشتراك منتهٍ" else "هذا الفرع لا يملك مساحة خاصة"; return }
        scope.launch { try { sums[b.uid] = BranchApi.summary(session, b, periods[b.uid] ?: "today"); errs.remove(b.uid) } catch (e: Exception) { errs[b.uid] = e.msg } }
    }
    LaunchedEffect(tick) {
        try {
            val (bs, removed) = BranchApi.list(session)
            if (removed.isNotEmpty()) msg = "تم فك ربط الفرع «" + removed.joinToString("، ") + "» لأن كلمة سر حسابه تغيّرت. اربطه من جديد."
            rows = bs
            val sp = ctx.getSharedPreferences("mufakir_branch_period", 0)
            bs.forEach { periods[it.uid] = sp.getString(it.uid, "today") ?: "today"; loadSum(it) }
            val (ms, tr) = BranchInbox.sync(ctx, session, sm)
            notes = ms; transfers = tr
            if (showInternal) ledger = BranchApi.ledger(session)
            if (ms.isNotEmpty()) onChanged()
        } catch (e: Exception) { msg = e.msg; if (rows == null) rows = emptyList() }
    }
    fun names(): Map<String, String> = (rows ?: emptyList()).associate { it.uid to it.name } + (session.uid to "هذا الحساب")

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("الفروع والمخازن", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            msg?.let { Text(it, color = cs.primary, fontSize = 12.sp) }
            notes.forEach { Text(it, color = cs.primary, fontSize = 12.sp) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilledTonalButton(onClick = { showTransfer = true }, enabled = !rows.isNullOrEmpty()) { Text("🚚 نقل مخزون") }
                FilledTonalButton(onClick = { showAdd = true }) { Text("+ ربط فرع") }
            }
            transfers.forEach { r ->
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.tertiaryContainer).padding(12.dp)) {
                    Text("🚚 طلب نقل مخزون من " + r.payload.optString("fromName").ifEmpty { "فرع" }, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = cs.onTertiaryContainer)
                    val ls = r.payload.optJSONArray("lines") ?: JSONArray()
                    for (i in 0 until ls.length()) ls.optJSONObject(i)?.let { Text(it.optString("name") + " × " + it.optDouble("qty"), fontSize = 12.sp, color = cs.onTertiaryContainer) }
                    Row {
                        TextButton(enabled = !busy, onClick = { busy = true; scope.launch {
                            try {
                                if (BranchApi.claim(session, r.id)) {
                                    val n = try { BranchInbox.addStock(session, sm?.items ?: emptyList(), ls, 1) } catch (e: Exception) { BranchApi.finish(session, r.id, "rejected", "apply_failed"); throw e }
                                    BranchApi.finish(session, r.id, "done"); msg = "تمت إضافة $n مادة إلى المخزون."; onChanged()
                                }
                                transfers = transfers.filter { it.id != r.id }
                            } catch (e: Exception) { msg = e.msg }
                            busy = false } }) { Text("قبول وإضافة للمخزون") }
                        TextButton(enabled = !busy, onClick = { busy = true; scope.launch {
                            try { if (BranchApi.claim(session, r.id)) BranchApi.finish(session, r.id, "rejected", "by_receiver"); transfers = transfers.filter { it.id != r.id } } catch (e: Exception) { msg = e.msg }
                            busy = false } }) { Text("رفض", color = cs.error) }
                    }
                }
            }
            if (rows == null) Text("جارٍ التحميل…", color = cs.onSurfaceVariant)
            if (rows?.isEmpty() == true) Text("لا توجد فروع مربوطة. اضغط «ربط فرع» وأدخل اسم المستخدم وكلمة مرور حساب الفرع.", fontSize = 12.sp, color = cs.onSurfaceVariant)
            rows?.forEach { b ->
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.surface).padding(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(b.name, Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 15.sp, color = cs.onSurface)
                        var del by remember { mutableStateOf(false) }
                        TextButton(onClick = { del = true }) { Text("فك الربط", color = cs.error, fontSize = 11.sp) }
                        if (del) AlertDialog(onDismissRequest = { del = false }, title = { Text("فك ربط «" + b.name + "»؟") },
                            confirmButton = { TextButton(onClick = { del = false; scope.launch { try { BranchApi.remove(session, b.uid); tick++ } catch (e: Exception) { msg = e.msg } } }) { Text("فك الربط", color = cs.error) } },
                            dismissButton = { TextButton(onClick = { del = false }) { Text("إلغاء") } })
                    }
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        PERIODS.forEach { (k, l) -> FilterChip(selected = (periods[b.uid] ?: "today") == k, onClick = {
                            periods[b.uid] = k; ctx.getSharedPreferences("mufakir_branch_period", 0).edit().putString(b.uid, k).apply(); sums.remove(b.uid); loadSum(b) }, label = { Text(l, fontSize = 11.sp) }) }
                        val cp = (periods[b.uid] ?: "today").split(":")
                        CustomRangeChip(cp.getOrElse(1) { "" }, cp.getOrElse(2) { "" }, cp[0] == "c") { f, t ->
                            val k = "c:$f:$t"; periods[b.uid] = k; ctx.getSharedPreferences("mufakir_branch_period", 0).edit().putString(b.uid, k).apply(); sums.remove(b.uid); loadSum(b) }
                    }
                    val sm2 = sums[b.uid]
                    if (sm2 != null) {
                        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column { Text("المبيعات", fontSize = 11.sp, color = cs.onSurfaceVariant); Text(m(sm2.sales) + " " + cur, fontWeight = FontWeight.Bold, fontSize = 13.sp) }
                            Column { Text("كلفة المباع", fontSize = 11.sp, color = cs.onSurfaceVariant); Text(m(sm2.cost) + " " + cur, fontWeight = FontWeight.Bold, fontSize = 13.sp) }
                            Column { Text("الأرباح", fontSize = 11.sp, color = cs.onSurfaceVariant); Text(m(sm2.profit) + " " + cur, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = if (sm2.profit >= 0) cs.primary else cs.error) }
                        }
                        Text(sm2.count.toString() + " قائمة", fontSize = 11.sp, color = cs.onSurfaceVariant)
                    } else Text(errs[b.uid] ?: "جارٍ تحميل الأرقام…", fontSize = 12.sp, color = if (errs[b.uid] != null) cs.error else cs.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp))
                }
            }
            if (showInternal && !rows.isNullOrEmpty()) {
                Text("الحسابات الداخلية بين الفروع", fontWeight = FontWeight.Bold, fontSize = 14.sp, color = cs.onBackground)
                val nm = names()
                val bal = HashMap<String, Double>()
                ledger.filter { !it.voided && it.amount > 0 }.forEach { e ->
                    val (a, b2) = if (e.from < e.to) e.from to e.to else e.to to e.from
                    bal["$a|$b2"] = (bal["$a|$b2"] ?: 0.0) + (if (e.from == a) e.amount else -e.amount)
                }
                bal.filter { Math.abs(it.value) > 1e-9 }.forEach { (k, v) ->
                    val (a, b2) = k.split("|"); val dn = if (v > 0) a else b2; val cr = if (v > 0) b2 else a
                    Text((nm[dn] ?: dn) + " يدين لـ " + (nm[cr] ?: cr) + ": " + m(Math.abs(v)) + " " + cur, fontSize = 13.sp, color = cs.onSurface)
                }
                FilledTonalButton(onClick = { showLedgerAdd = true }) { Text("+ قيد جديد / تسوية") }
                ledger.take(30).forEach { e ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text((nm[e.from] ?: "؟") + " ← " + (nm[e.to] ?: "؟") + " · " + m(e.amount) + (if (e.note.isNotEmpty()) " · " + e.note else "") + (if (e.voided) " (ملغى)" else ""), Modifier.weight(1f), fontSize = 11.sp, color = cs.onSurfaceVariant)
                        if (!e.voided) TextButton(onClick = { scope.launch { try { BranchApi.ledgerVoid(session, e.id); tick++ } catch (x: Exception) { msg = x.msg } } }) { Text("إلغاء", fontSize = 11.sp) }
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }

    if (showAdd) {
        var id by remember { mutableStateOf("") }; var pw by remember { mutableStateOf("") }; var ro by remember { mutableStateOf(false) }; var err by remember { mutableStateOf<String?>(null) }; var bz by remember { mutableStateOf(false) }
        AlertDialog(onDismissRequest = { if (!bz) showAdd = false }, title = { Text("ربط فرع") },
            text = { Column {
                OutlinedTextField(id, { id = it }, singleLine = true, label = { Text("اسم مستخدم الفرع أو هاتفه") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(pw, { pw = it }, singleLine = true, label = { Text("كلمة مرور الفرع") }, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 6.dp)) { Checkbox(ro, { ro = it }); Text("قراءة فقط", fontSize = 12.sp) }
                err?.let { Text(it, color = cs.error, fontSize = 12.sp) }
            } },
            confirmButton = { TextButton(enabled = !bz && id.isNotBlank() && pw.isNotBlank(), onClick = { bz = true; err = null; scope.launch { try { BranchApi.add(session, id.trim(), pw, if (ro) "read" else "full"); showAdd = false; tick++ } catch (e: Exception) { err = e.msg }; bz = false } }) { Text(if (bz) "جارٍ الربط…" else "ربط") } },
            dismissButton = { TextButton(onClick = { showAdd = false }) { Text("إلغاء") } })
    }
    if (showTransfer) TransferDialog(session, rows ?: emptyList(), sm?.items ?: emptyList(), onClose = { showTransfer = false }, onSent = { showTransfer = false; msg = "أُرسل الطلب. لم يتغير مخزونك بعد: عندما يؤكد المستلم تُحذف الكميات من مخزونك تلقائياً." })
    if (showLedgerAdd) {
        val nm = names(); val parties = nm.keys.toList()
        var from by remember { mutableStateOf(parties.firstOrNull() ?: "") }; var to by remember { mutableStateOf(parties.getOrNull(1) ?: "") }; var amt by remember { mutableStateOf("") }; var note by remember { mutableStateOf("") }; var err by remember { mutableStateOf<String?>(null) }
        AlertDialog(onDismissRequest = { showLedgerAdd = false }, title = { Text("قيد داخلي: «يدين لـ»") },
            text = { Column {
                Text("المدين:", fontSize = 12.sp); Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { parties.forEach { p -> FilterChip(selected = from == p, onClick = { from = p }, label = { Text(nm[p] ?: p, fontSize = 11.sp) }) } }
                Text("الدائن:", fontSize = 12.sp); Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { parties.forEach { p -> FilterChip(selected = to == p, onClick = { to = p }, label = { Text(nm[p] ?: p, fontSize = 11.sp) }) } }
                OutlinedTextField(amt, { amt = it }, singleLine = true, label = { Text("المبلغ") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(note, { note = it }, singleLine = true, label = { Text("ملاحظة") }, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
                err?.let { Text(it, color = cs.error, fontSize = 12.sp) }
            } },
            confirmButton = { TextButton(onClick = { scope.launch { try { BranchApi.ledgerAdd(session, from, to, amt.replace(",", "").toDoubleOrNull() ?: 0.0, note); showLedgerAdd = false; tick++ } catch (e: Exception) { err = e.msg } } }) { Text("حفظ") } },
            dismissButton = { TextButton(onClick = { showLedgerAdd = false }) { Text("إلغاء") } })
    }
}

@Composable
private fun TransferDialog(session: Session, branches: List<Br>, prods: List<Prod>, onClose: () -> Unit, onSent: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var to by remember { mutableStateOf(branches.firstOrNull()?.uid ?: "") }
    var q by remember { mutableStateOf("") }
    val lines = remember { mutableStateListOf<Pair<Prod, String>>() }
    var err by remember { mutableStateOf<String?>(null) }; var bz by remember { mutableStateOf(false) }
    val hits = if (q.trim().length < 2) emptyList() else prods.filter { it.name.contains(q.trim(), true) || it.code == q.trim() }.take(6)
    AlertDialog(onDismissRequest = { if (!bz) onClose() }, title = { Text("🚚 نقل مخزون", fontSize = 15.sp, fontWeight = FontWeight.Bold) },
        text = { Column(Modifier.verticalScroll(rememberScrollState())) {
            Text("إلى:", fontSize = 12.sp)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { branches.forEach { b -> FilterChip(selected = to == b.uid, onClick = { to = b.uid }, label = { Text(b.name, fontSize = 11.sp) }) } }
            OutlinedTextField(q, { q = it }, singleLine = true, label = { Text("ابحث عن مادة") }, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
            hits.forEach { p -> TextButton(onClick = { if (lines.none { it.first.id == p.id }) lines.add(p to "1"); q = "" }) { Text(p.name + " (مخزون " + m(p.stock) + ")", fontSize = 12.sp) } }
            lines.toList().forEachIndexed { i, (p, qs) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(p.name, Modifier.weight(1f), fontSize = 12.sp, maxLines = 1)
                    OutlinedTextField(qs, { v -> lines[i] = p to v }, singleLine = true, modifier = Modifier.width(80.dp))
                    TextButton(onClick = { lines.removeAt(i) }) { Text("حذف", color = cs.error, fontSize = 11.sp) }
                }
            }
            Text("هذا «نقل» وليس نسخاً: بعد أن يؤكد المستلم الاستلام تُحذف الكميات من مخزونك.", fontSize = 11.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
            err?.let { Text(it, color = cs.error, fontSize = 12.sp) }
        } },
        confirmButton = { TextButton(enabled = !bz && lines.isNotEmpty() && to.isNotEmpty(), onClick = {
            val out = JSONArray()
            for ((p, qs) in lines) {
                val qty = qs.replace(",", "").toDoubleOrNull() ?: 0.0
                if (!(qty > 0)) { err = "أدخل كمية صحيحة لكل مادة."; return@TextButton }
                if (qty > p.stock + 1e-9) { err = "الكمية من «" + p.name + "» أكبر من مخزونها (" + m(p.stock) + ")."; return@TextButton }
                out.put(JSONObject().put("code", p.code).put("name", p.name).put("qty", qty).put("unit", p.unit).put("costPrice", p.cost).put("retailPrice", p.price).put("wholesalePrice", p.wholesale).put("piecesPerCarton", if (p.perCarton > 0) p.perCarton else 1.0))
            }
            bz = true; err = null
            scope.launch { try { BranchApi.reqAdd(session, "transfer", session.uid, to, JSONObject().put("fromName", session.storeName.ifEmpty { session.displayName }).put("lines", out)); onSent() } catch (e: Exception) { err = e.msg }; bz = false }
        }) { Text(if (bz) "جارٍ الإرسال…" else "إرسال طلب النقل") } },
        dismissButton = { TextButton(onClick = onClose) { Text("إلغاء") } })
}
