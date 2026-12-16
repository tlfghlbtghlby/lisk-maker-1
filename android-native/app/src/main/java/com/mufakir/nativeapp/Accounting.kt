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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

data class JLine(val acc: String, val debit: Double, val credit: Double)
data class JEntry(val id: String, val date: String, val desc: String, val kind: String, val source: String, val number: String, val lines: List<JLine>)
data class Acct(val id: String, val code: String, val name: String, val type: String, val parent: String? = null, val isGroup: Boolean = false, val system: Boolean = false)
class Bal(var debit: Double = 0.0, var credit: Double = 0.0, var balance: Double = 0.0)

/** محرك المحاسبة: نقل حرفي لـ src/utils/accounting.ts (القيود التلقائية تُحسب دائماً من الأصل ولا تُخزَّن). */
object AccEngine {
    val TYPE_LABEL = mapOf("asset" to "أصول", "liability" to "خصوم", "equity" to "حقوق ملكية", "revenue" to "إيرادات", "expense" to "مصروفات")
    val DEFAULT = listOf(
        Acct("a1", "1", "الأصول", "asset", null, true, true), Acct("cash", "1101", "الصندوق", "asset", "a1", false, true),
        Acct("bank", "1102", "البنوك والدفع الإلكتروني", "asset", "a1", false, true), Acct("ar", "1201", "ذمم الزبائن (المدينون)", "asset", "a1", false, true),
        Acct("inv", "1301", "المخزون", "asset", "a1", false, true), Acct("supdep", "1203", "دفعات مقدمة للموردين", "asset", "a1", false, true),
        Acct("chk_in", "1202", "أوراق القبض (شيكات واردة)", "asset", "a1", false, true), Acct("fa", "1401", "الأصول الثابتة", "asset", "a1", false, true),
        Acct("accdep", "1402", "مجمع الإهلاك", "asset", "a1", false, true),
        Acct("a2", "2", "الخصوم", "liability", null, true, true), Acct("ap", "2101", "ذمم الموردين (الدائنون)", "liability", "a2", false, true),
        Acct("chk_out", "2102", "أوراق الدفع (شيكات صادرة)", "liability", "a2", false, true), Acct("custdep", "2103", "عربونات الزبائن (دفعات مقدمة)", "liability", "a2", false, true),
        Acct("sal", "2201", "رواتب مستحقة", "liability", "a2", false, true),
        Acct("a3", "3", "حقوق الملكية", "equity", null, true, true), Acct("cap", "3101", "رأس المال", "equity", "a3", false, true),
        Acct("open", "3201", "أرصدة افتتاحية وتسويات", "equity", "a3", false, true), Acct("draw", "3301", "مسحوبات المالك", "equity", "a3", false, true),
        Acct("a4", "4", "الإيرادات", "revenue", null, true, true), Acct("sales", "4101", "المبيعات", "revenue", "a4", false, true),
        Acct("salesret", "4102", "مردودات المبيعات", "revenue", "a4", false, true), Acct("inc", "4201", "إيرادات أخرى", "revenue", "a4", false, true),
        Acct("a5", "5", "المصروفات", "expense", null, true, true), Acct("cogs", "5101", "تكلفة البضاعة المباعة", "expense", "a5", false, true),
        Acct("exp", "5201", "مصروفات عامة", "expense", "a5", false, true), Acct("depr", "5401", "مصروف الإهلاك", "expense", "a5", false, true),
        Acct("stkdiff", "5301", "فروقات الجرد", "expense", "a5", false, true),
    )
    val GROUPS = listOf(
        "sales" to listOf("sale", "cogs", "ret", "retcost", "loose", "loosecost"), "debts" to listOf("pay", "cdebt"),
        "purchases" to listOf("sopen", "purch", "spay", "sret"), "expenses" to listOf("exp", "inc"),
        "payroll" to listOf("payroll", "payrolllater"),
        "other" to listOf("check", "checkclr", "checkbad", "asset", "depr", "order", "orderdone", "ordercancel"),
    )
    private fun r3(n: Double) = Math.round(n * 1000) / 1000.0
    private fun day(v: String) = v.take(10)
    private fun arr(o: JSONObject?, k: String): List<JSONObject> { val a = o?.optJSONArray(k) ?: return emptyList(); return (0 until a.length()).mapNotNull { a.optJSONObject(it) } }
    private fun JSONObject.d(k: String) = optDouble(k, 0.0).let { if (it.isNaN()) 0.0 else it }
    private fun JSONObject.str(k: String) = if (has(k) && !isNull(k)) optString(k) else ""

    fun derive(data: JSONObject): List<JEntry> {
        val out = ArrayList<JEntry>()
        val st = data.optJSONObject("settings") ?: JSONObject()
        val acc = st.optJSONObject("accounting")
        var n = 0
        fun push(date: String, desc: String, src: String, ref: String, lines: List<JLine>) {
            val ls = lines.filter { it.debit > 0 || it.credit > 0 }.map { JLine(it.acc, r3(it.debit), r3(it.credit)) }
            if (ls.size < 2) return
            out.add(JEntry("auto:$src:$ref:${n++}", day(date), desc, "auto", src, "", ls))
        }
        fun L(a: String, d: Double, c: Double) = JLine(a, d, c)
        val products = arr(data, "products")
        for (i in arr(data, "invoices")) {
            val total = i.d("total"); val paid = Math.min(i.d("paidAmount"), total)
            val debtApplied = !(i.has("debtApplied") && !i.optBoolean("debtApplied", true))
            val credit = if (!debtApplied) 0.0 else Math.max(0.0, total - paid)
            val payAcc = if (i.optJSONObject("paymentMethod") != null) "bank" else "cash"
            val returned = i.d("totalReturnedAmount")
            val date = i.str("date").ifEmpty { i.str("createdAt") }
            val no = i.str("invoiceNumber"); val id = i.str("id")
            push(date, "قائمة بيع $no — ${i.str("customerName").ifEmpty { "نقدي" }}", "sale", id, listOf(L(payAcc, paid, 0.0), L("ar", credit, 0.0), L("sales", 0.0, paid + credit)))
            push(date, "تكلفة قائمة $no", "cogs", id, listOf(L("cogs", i.d("totalCost"), 0.0), L("inv", 0.0, i.d("totalCost"))))
            val rets = arr(i, "returnedItems")
            if (rets.isNotEmpty()) for (r in rets) {
                val amt = r.d("refundAmount"); val cost = r.d("costPrice") * r.d("quantity")
                val rd = r.str("returnedAt").ifEmpty { date }
                push(rd, "إرجاع من قائمة $no: ${r.str("productName")}", "ret", "$id:${r.str("id")}",
                    listOf(L("salesret", amt, 0.0), L(if (i.str("customerId").isNotEmpty() && debtApplied) "ar" else payAcc, 0.0, amt)))
                push(rd, "استرجاع تكلفة ${r.str("productName")}", "retcost", "$id:${r.str("id")}", listOf(L("inv", cost, 0.0), L("cogs", 0.0, cost)))
            } else if (returned > 0) {
                push(i.str("updatedAt").ifEmpty { date }, "إرجاع من قائمة $no", "ret", id,
                    listOf(L("salesret", returned, 0.0), L(if (i.str("customerId").isNotEmpty()) "ar" else payAcc, 0.0, returned)))
            }
        }
        for (p in arr(data, "payments")) {
            if (p.optBoolean("voided", false)) continue
            push(p.str("date"), "سداد دين: ${p.str("customerName")} (${p.str("receiptNumber")})", "pay", p.str("id"), listOf(L("cash", p.d("amount"), 0.0), L("ar", 0.0, p.d("amount"))))
        }
        for (d in arr(st, "customerDebtEntries")) push(d.str("date"), "دين مضاف على ${d.str("customerName")}", "cdebt", d.str("id"), listOf(L("ar", d.d("amount"), 0.0), L("open", 0.0, d.d("amount"))))
        for (l in arr(st, "looseReturns")) {
            var cost = 0.0
            for (x in arr(l, "lines")) cost += (products.firstOrNull { it.str("id") == x.str("productId") }?.d("costPrice") ?: 0.0) * x.d("quantity")
            push(l.str("date"), "مرتجع بدون قائمة ${l.str("receiptNumber")}" + (if (l.str("customerName").isNotEmpty()) " — " + l.str("customerName") else ""), "loose", l.str("id"),
                listOf(L("salesret", l.d("total"), 0.0), L("ar", 0.0, l.d("debtReduction")), L("cash", 0.0, l.d("cashRefund"))))
            push(l.str("date"), "استرجاع تكلفة مرتجع ${l.str("receiptNumber")}", "loosecost", l.str("id"), listOf(L("inv", cost, 0.0), L("cogs", 0.0, cost)))
        }
        val sups = arr(st, "suppliers")
        for (s in sups) if (s.d("openingDebt") > 0) push(s.str("createdAt"), "دين سابق للمورد ${s.str("company")}", "sopen", s.str("id"), listOf(L("open", s.d("openingDebt"), 0.0), L("ap", 0.0, s.d("openingDebt"))))
        fun supName(id: String) = sups.firstOrNull { it.str("id") == id }?.str("company") ?: ""
        for (t in arr(st, "supplierTxns")) {
            val total = t.d("total")
            when (t.str("type")) {
                "purchase" -> { val paid = Math.min(t.d("paid"), total)
                    push(t.str("date"), "مشتريات من ${supName(t.str("supplierId"))} ${t.str("invoiceNo")}", "purch", t.str("id"), listOf(L("inv", total, 0.0), L("cash", 0.0, paid), L("ap", 0.0, total - paid))) }
                "payment" -> push(t.str("date"), "تسديد للمورد ${supName(t.str("supplierId"))}", "spay", t.str("id"), listOf(L("ap", total, 0.0), L("cash", 0.0, total)))
                "return" -> push(t.str("date"), "مرتجع مشتريات إلى ${supName(t.str("supplierId"))}", "sret", t.str("id"), listOf(L("ap", total, 0.0), L("inv", 0.0, total)))
            }
        }
        for (e in arr(st, "expenses")) push(e.str("date"), "مصروف: ${e.str("category")}" + (if (e.str("description").isNotEmpty()) " — " + e.str("description") else ""), "exp", e.str("id"),
            listOf(L("exp:" + e.str("category").ifEmpty { "عام" }, e.d("amount"), 0.0), L(if (e.has("fromCash") && !e.optBoolean("fromCash", true)) "bank" else "cash", 0.0, e.d("amount"))))
        for (e in arr(st, "incomes")) push(e.str("date"), "إيراد: ${e.str("category")}" + (if (e.str("description").isNotEmpty()) " — " + e.str("description") else ""), "inc", e.str("id"),
            listOf(L(if (e.has("toCash") && !e.optBoolean("toCash", true)) "bank" else "cash", e.d("amount"), 0.0), L("inc:" + e.str("category").ifEmpty { "عام" }, 0.0, e.d("amount"))))
        for (r in arr(acc, "payrolls")) {
            val net = r.d("net"); val paid = Math.min(r.d("paid"), net)
            push(r.str("date"), "رواتب شهر ${r.str("month")}", "payroll", r.str("id"), listOf(L("exp:رواتب", net, 0.0), L("cash", 0.0, paid), L("sal", 0.0, net - paid)))
            arr(r, "later").forEachIndexed { k, x -> push(x.str("date"), "تسديد متبقي رواتب ${r.str("month")}", "payrolllater", "${r.str("id")}:$k", listOf(L("sal", x.d("amount"), 0.0), L("cash", 0.0, x.d("amount")))) }
        }
        for (c in arr(acc, "checks")) {
            val a = c.d("amount"); val inn = c.str("kind") == "in"
            val tag = (if (inn) "شيك وارد" else "شيك صادر") + " ${c.str("number")} — ${c.str("party")}"
            val ctr = c.str("counter")
            push(c.str("issueDate"), tag, "check", c.str("id"), if (inn) listOf(L("chk_in", a, 0.0), L(ctr.ifEmpty { "ar" }, 0.0, a)) else listOf(L(ctr.ifEmpty { "ap" }, a, 0.0), L("chk_out", 0.0, a)))
            val cd = c.str("clearedAt").ifEmpty { c.str("dueDate") }
            if (c.str("status") == "cleared") push(cd, "صرف $tag", "checkclr", c.str("id"), if (inn) listOf(L("bank", a, 0.0), L("chk_in", 0.0, a)) else listOf(L("chk_out", a, 0.0), L("bank", 0.0, a)))
            if (c.str("status") == "bounced" || c.str("status") == "cancelled") push(cd, (if (c.str("status") == "bounced") "ارتجاع" else "إلغاء") + " $tag", "checkbad", c.str("id"),
                if (inn) listOf(L(ctr.ifEmpty { "ar" }, a, 0.0), L("chk_in", 0.0, a)) else listOf(L("chk_out", a, 0.0), L(ctr.ifEmpty { "ap" }, 0.0, a)))
        }
        for (f in arr(acc, "assets")) {
            val cost = f.d("cost")
            push(f.str("date"), "شراء أصل ثابت: ${f.str("name")}", "asset", f.str("id"), listOf(L("fa", cost, 0.0), L(f.str("payAcc").ifEmpty { "cash" }, 0.0, cost)))
            val months = Math.max(1, Math.round((if (f.d("lifeYears") > 0) f.d("lifeYears") else 1.0) * 12).toInt())
            val per = r3((cost - f.d("salvage")) / months)
            val start = try { LocalDate.parse(f.str("date").take(10)) } catch (e: Exception) { null } ?: continue
            val now = LocalDate.now()
            for (k in 1..months) {
                val due = start.plusMonths(k.toLong())
                if (due.isAfter(now)) break
                push(due.toString(), "إهلاك ${f.str("name")} — شهر $k/$months", "depr", "${f.str("id")}:$k", listOf(L("depr", per, 0.0), L("accdep", 0.0, per)))
            }
        }
        for (o in arr(acc, "orders")) {
            val dep = o.d("deposit"); if (!(dep > 0)) continue
            val sale = o.str("kind") == "sale"; val tag = (if (sale) "طلبية زبون" else "طلبية مورد") + " — ${o.str("party")}"
            push(o.str("date"), "عربون $tag", "order", o.str("id"), if (sale) listOf(L("cash", dep, 0.0), L("custdep", 0.0, dep)) else listOf(L("supdep", dep, 0.0), L("cash", 0.0, dep)))
            val dd = o.str("doneAt").ifEmpty { o.str("date") }
            if (o.str("status") == "delivered") push(dd, "تسليم $tag: تسوية العربون", "orderdone", o.str("id"), if (sale) listOf(L("custdep", dep, 0.0), L("ar", 0.0, dep)) else listOf(L("ap", dep, 0.0), L("supdep", 0.0, dep)))
            if (o.str("status") == "cancelled") push(dd, "إلغاء $tag: رد العربون", "ordercancel", o.str("id"), if (sale) listOf(L("custdep", dep, 0.0), L("cash", 0.0, dep)) else listOf(L("cash", dep, 0.0), L("supdep", 0.0, dep)))
        }
        if (acc?.optBoolean("autoOpeningStock", true) != false && products.isNotEmpty()) {
            // قيمة المخزن الفعلية بسعر التكلفة من الكمية الحالية (stock)
            val physical = r3(products.sumOf { it.d("costPrice") * (if (it.has("stock")) it.d("stock") else it.d("quantity")) })
            val manual = manualEntries(st)
            val book = r3(out.sumOf { e -> e.lines.filter { it.acc == "inv" }.sumOf { it.debit - it.credit } } + manual.sumOf { e -> e.lines.filter { it.acc == "inv" }.sumOf { it.debit - it.credit } })
            val diff = r3(physical - book)
            if (Math.abs(diff) > 0.5) {
                val first = out.map { it.date }.filter { it.isNotEmpty() }.minOrNull() ?: isoNow()
                push(first, "بضاعة أول المدة / مطابقة المخزن (تلقائي)", "openstock", "inv",
                    if (diff > 0) listOf(L("inv", diff, 0.0), L("open", 0.0, diff)) else listOf(L("open", -diff, 0.0), L("inv", 0.0, -diff)))
            }
        }
        return out
    }

    fun manualEntries(st: JSONObject): List<JEntry> = arr(st.optJSONObject("accounting"), "entries").map { e ->
        JEntry(e.str("id"), e.str("date").take(10), e.str("description"), e.str("kind").ifEmpty { "manual" }, "", e.str("number"),
            arr(e, "lines").map { JLine(it.str("accountId"), it.d("debit"), it.d("credit")) })
    }

    fun all(data: JSONObject): Pair<List<JEntry>, Map<String, Int>> {
        val st = data.optJSONObject("settings") ?: JSONObject()
        val acc = st.optJSONObject("accounting")
        val autoAll = if (acc?.has("autoPost") == true && !acc.optBoolean("autoPost", true)) emptyList() else derive(data)
        val srcOff = acc?.optJSONObject("sources")
        fun groupOf(src: String) = GROUPS.firstOrNull { it.second.contains(src) }?.first
        val auto = autoAll.filter { it.source.isEmpty() || it.source == "openstock" || srcOff?.let { s -> val g = groupOf(it.source) ?: ""; !(s.has(g) && !s.optBoolean(g, true)) } ?: true }
        val counts = HashMap<String, Int>(); for (e in autoAll) groupOf(e.source)?.let { counts[it] = (counts[it] ?: 0) + 1 }
        return (auto + manualEntries(st)).sortedBy { it.date } to counts
    }

    fun accounts(st: JSONObject, entries: List<JEntry>): List<Acct> {
        val list = ArrayList(DEFAULT)
        arr(st.optJSONObject("accounting"), "accounts").forEach { list.add(Acct(it.str("id"), it.str("code"), it.str("name"), it.str("type").ifEmpty { "expense" }, it.str("parentId").ifEmpty { null }, it.optBoolean("isGroup", false), false)) }
        val ids = list.map { it.id }.toHashSet()
        for (e in entries) for (l in e.lines) {
            if (ids.contains(l.acc)) continue
            ids.add(l.acc)
            if (l.acc.startsWith("exp:")) list.add(Acct(l.acc, "52" + list.size.toString().padStart(3, '0'), l.acc.substring(4), "expense", "a5"))
            else if (l.acc.startsWith("inc:")) list.add(Acct(l.acc, "42" + list.size.toString().padStart(3, '0'), l.acc.substring(4), "revenue", "a4"))
        }
        return list
    }

    fun debitNature(t: String) = t == "asset" || t == "expense"

    fun balances(entries: List<JEntry>, accounts: List<Acct>, from: String, to: String): Map<String, Bal> {
        val m = HashMap<String, Bal>(); for (a in accounts) m[a.id] = Bal()
        for (e in entries) {
            if (from.isNotEmpty() && e.date < from) continue; if (to.isNotEmpty() && e.date > to) continue
            for (l in e.lines) m[l.acc]?.let { it.debit += l.debit; it.credit += l.credit }
        }
        val t = accounts.associate { it.id to it.type }
        for ((id, b) in m) { b.debit = r3(b.debit); b.credit = r3(b.credit); b.balance = r3(if (debitNature(t[id] ?: "asset")) b.debit - b.credit else b.credit - b.debit) }
        return m
    }
}

object AccRepo {
    private suspend fun edit(s: Session, f: (JSONObject) -> Unit) {
        val tx = Tx(s).init()
        val st = tx.settings()
        val acc = st.optJSONObject("accounting") ?: JSONObject().also { st.put("accounting", it) }
        f(acc)
        tx.settingsChanged(); tx.commit()
    }

    suspend fun addEntry(s: Session, date: String, desc: String, kind: String, lines: List<JLine>) = edit(s) { acc ->
        val seq = acc.optInt("seq", 0) + 1
        val prefix = when (kind) { "receipt" -> "قب-"; "payment" -> "صر-"; else -> "ق-" }
        val ls = JSONArray(); lines.forEach { ls.put(JSONObject().put("accountId", it.acc).put("debit", it.debit).put("credit", it.credit)) }
        val arr = acc.optJSONArray("entries") ?: JSONArray().also { acc.put("entries", it) }
        arr.put(JSONObject().put("id", "je_" + System.currentTimeMillis().toString(36) + (1000..9999).random().toString(36))
            .put("date", date).put("description", desc).put("kind", kind).put("number", prefix + seq).put("lines", ls).put("createdAt", isoNow()))
        acc.put("seq", seq)
    }

    suspend fun deleteEntry(s: Session, id: String) = edit(s) { acc ->
        val old = acc.optJSONArray("entries") ?: JSONArray(); val na = JSONArray()
        for (i in 0 until old.length()) { val o = old.optJSONObject(i); if (o == null || o.optString("id") != id) na.put(old.get(i)) }
        acc.put("entries", na)
    }

    suspend fun addAccount(s: Session, code: String, name: String, type: String) = edit(s) { acc ->
        val arr = acc.optJSONArray("accounts") ?: JSONArray().also { acc.put("accounts", it) }
        arr.put(JSONObject().put("id", "ac_" + System.currentTimeMillis().toString(36)).put("code", code.ifBlank { (100 + arr.length()).toString() }).put("name", name.trim()).put("type", type))
    }

    suspend fun deleteAccount(s: Session, id: String) = edit(s) { acc ->
        val old = acc.optJSONArray("accounts") ?: JSONArray(); val na = JSONArray()
        for (i in 0 until old.length()) { val o = old.optJSONObject(i); if (o == null || o.optString("id") != id) na.put(old.get(i)) }
        acc.put("accounts", na)
    }
}

private fun am(v: Double) = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

@Composable
private fun AccPicker(label: String, accounts: List<Acct>, value: String, onPick: (String) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    val cs = MaterialTheme.colorScheme
    val cur = accounts.firstOrNull { it.id == value }
    Column(modifier.clip(RoundedCornerShape(12.dp)).background(cs.surfaceVariant).clickable { open = true }.padding(horizontal = 10.dp, vertical = 8.dp)) {
        Text(label, fontSize = 10.sp, color = cs.onSurfaceVariant)
        Text(cur?.let { it.code + " " + it.name } ?: value, fontSize = 13.sp, maxLines = 1, color = cs.onSurface)
    }
    if (open) {
        var q by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Text(label, fontSize = 15.sp) },
            text = {
                Column {
                    OutlinedTextField(q, { q = it }, singleLine = true, placeholder = { Text("بحث") }, modifier = Modifier.fillMaxWidth())
                    Column(Modifier.height(320.dp).verticalScroll(rememberScrollState())) {
                        accounts.filter { !it.isGroup && (q.isBlank() || it.name.contains(q) || it.code.contains(q)) }.sortedBy { it.code }.forEach { a ->
                            Text(a.code + "  " + a.name, Modifier.fillMaxWidth().clickable { onPick(a.id); open = false }.padding(vertical = 10.dp), fontSize = 14.sp)
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { open = false }) { Text("إغلاق") } },
        )
    }
}

private val ACC_TABS = listOf("coa" to "دليل الحسابات", "journal" to "القيود", "vouchers" to "السندات", "ledger" to "كشف حساب", "trial" to "ميزان المراجعة", "statements" to "القوائم المالية")

@Composable
fun AccountingScreen(session: Session, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<JSONObject?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    var tab by remember { mutableStateOf("statements") }
    var period by remember { mutableStateOf("all") }
    var cFrom by remember { mutableStateOf("") }
    var cTo by remember { mutableStateOf("") }
    LaunchedEffect(reload) { err = null; try { data = BackupRepo.export(session) } catch (e: Exception) { err = e.msg } }
    val today = todayStr()
    val (from, to) = when (period) { "month" -> today.take(7) + "-01" to today; "year" -> today.take(4) + "-01-01" to today; "custom" -> cFrom.take(10) to cTo.take(10); else -> "" to "" }

    val d = data
    val calc = remember(d) {
        if (d == null) null else {
            val st = d.optJSONObject("settings") ?: JSONObject()
            val (entries, _) = AccEngine.all(d)
            Triple(entries, AccEngine.accounts(st, entries), st)
        }
    }
    fun mutate(block: suspend () -> Unit) { scope.launch { try { block(); reload++; onChanged() } catch (e: Exception) { err = e.msg } } }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("المحاسبة", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            IconButton(onClick = { data = null; reload++ }) { Icon(Icons.Filled.Refresh, "تحديث") }
        }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ACC_TABS.forEach { (k, l) -> FilterChip(selected = tab == k, onClick = { tab = k }, label = { Text(l) }) }
        }
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("all" to "كل الفترات", "year" to "هذه السنة", "month" to "هذا الشهر").forEach { (k, l) -> FilterChip(selected = period == k, onClick = { period = k }, label = { Text(l, fontSize = 12.sp) }) }
            CustomRangeChip(cFrom, cTo, period == "custom") { f, t -> cFrom = f; cTo = t; period = "custom" }
        }
        if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
        if (calc == null) { Row(Modifier.padding(24.dp)) { CircularProgressIndicator() }; return@Column }
        val (entries, accounts, _) = calc
        val bal = AccEngine.balances(entries, accounts, from, to)
        val postable = accounts.filter { !it.isGroup }
        val byId = accounts.associateBy { it.id }
        fun nameOf(id: String) = byId[id]?.let { it.code + " " + it.name } ?: id
        val inRange = entries.filter { (from.isEmpty() || it.date >= from) && (to.isEmpty() || it.date <= to) }

        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when (tab) {
                "coa" -> {
                    var code by remember { mutableStateOf("") }
                    var name by remember { mutableStateOf("") }
                    var type by remember { mutableStateOf("expense") }
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("حساب جديد", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedTextField(code, { code = it }, label = { Text("الرمز") }, singleLine = true, modifier = Modifier.width(90.dp))
                            OutlinedTextField(name, { name = it }, label = { Text("الاسم") }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            AccEngine.TYPE_LABEL.forEach { (k, l) -> FilterChip(selected = type == k, onClick = { type = k }, label = { Text(l, fontSize = 11.sp) }) }
                        }
                        Button(onClick = { if (name.isNotBlank()) mutate { AccRepo.addAccount(session, code, name, type); code = ""; name = "" } }, shape = RoundedCornerShape(12.dp)) { Text("إضافة الحساب") }
                    }
                    accounts.sortedWith(compareBy({ it.code.length > 0 && it.code[0].isDigit() }, { it.code })).sortedBy { it.code }.forEach { a ->
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(if (a.isGroup) cs.secondaryContainer else cs.surface).padding(horizontal = if (a.parent != null) 20.dp else 10.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(a.code + "  " + a.name, Modifier.weight(1f), fontSize = 13.sp, fontWeight = if (a.isGroup) FontWeight.Bold else FontWeight.Normal)
                            if (!a.isGroup) Text(am(bal[a.id]?.balance ?: 0.0), fontSize = 13.sp, fontWeight = FontWeight.Bold)
                            if (!a.system && !a.id.contains(":")) IconButton(onClick = { mutate { AccRepo.deleteAccount(session, a.id) } }) { Icon(Icons.Filled.Delete, "حذف", tint = cs.error) }
                        }
                    }
                }
                "journal" -> {
                    var showAuto by remember { mutableStateOf(true) }
                    val jl = remember { mutableStateListOf(JLine("cash", 0.0, 0.0), JLine("cap", 0.0, 0.0)) }
                    val txt = remember { mutableStateListOf("", "", "", "") }
                    var jdate by remember { mutableStateOf(today) }
                    var jdesc by remember { mutableStateOf("") }
                    var jerr by remember { mutableStateOf<String?>(null) }
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("قيد يومية يدوي", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedTextField(jdate, { jdate = it }, label = { Text("التاريخ") }, singleLine = true, modifier = Modifier.width(130.dp))
                            OutlinedTextField(jdesc, { jdesc = it }, label = { Text("البيان") }, singleLine = true, modifier = Modifier.weight(1f))
                        }
                        jl.forEachIndexed { i, l ->
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                AccPicker("الحساب", accounts, l.acc, { jl[i] = jl[i].copy(acc = it) }, Modifier.weight(1f))
                                OutlinedTextField(txt[i * 2], { txt[i * 2] = it; if (it.isNotEmpty()) txt[i * 2 + 1] = "" }, label = { Text("مدين") }, singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.width(84.dp))
                                OutlinedTextField(txt[i * 2 + 1], { txt[i * 2 + 1] = it; if (it.isNotEmpty()) txt[i * 2] = "" }, label = { Text("دائن") }, singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.width(84.dp))
                            }
                        }
                        val lines = jl.mapIndexed { i, l -> JLine(l.acc, txt.getOrElse(i * 2) { "" }.toDoubleOrNull() ?: 0.0, txt.getOrElse(i * 2 + 1) { "" }.toDoubleOrNull() ?: 0.0) }
                        val td = lines.sumOf { it.debit }; val tc = lines.sumOf { it.credit }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(onClick = { jl.add(JLine("cash", 0.0, 0.0)); txt.add(""); txt.add("") }) { Text("+ سطر") }
                            Text("مدين ${am(td)} · دائن ${am(tc)}", Modifier.weight(1f), fontSize = 12.sp, color = if (Math.abs(td - tc) < 0.0005) cs.primary else cs.error)
                            Button(onClick = {
                                val ls = lines.filter { it.debit > 0 || it.credit > 0 }
                                if (ls.size < 2) jerr = "أدخل سطرين على الأقل."
                                else if (Math.abs(td - tc) > 0.0005) jerr = "القيد غير متوازن: مجموع المدين يجب أن يساوي مجموع الدائن."
                                else { jerr = null; mutate { AccRepo.addEntry(session, jdate, jdesc.ifBlank { "قيد يدوي" }, "manual", ls); jdesc = ""; for (k in txt.indices) txt[k] = "" } }
                            }, shape = RoundedCornerShape(12.dp)) { Text("حفظ") }
                        }
                        if (jerr != null) Text(jerr!!, color = cs.error, fontSize = 12.sp)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.Checkbox(checked = showAuto, onCheckedChange = { showAuto = it })
                        Text("إظهار القيود التلقائية", fontSize = 12.sp)
                    }
                    inRange.reversed().filter { showAuto || it.kind != "auto" }.take(200).forEach { e -> EntryCard(e, ::nameOf, if (e.kind == "auto") null else ({ mutate { AccRepo.deleteEntry(session, e.id) } })) }
                }
                "vouchers" -> {
                    var receipt by remember { mutableStateOf(true) }
                    var vacc by remember { mutableStateOf("inc:عام") }
                    var vbox by remember { mutableStateOf("cash") }
                    var vamt by remember { mutableStateOf("") }
                    var vdesc by remember { mutableStateOf("") }
                    var vdate by remember { mutableStateOf(today) }
                    val accs = if (accounts.none { it.id == vacc }) accounts + Acct(vacc, "42999", vacc.removePrefix("inc:"), "revenue", "a4") else accounts
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FilterChip(selected = receipt, onClick = { receipt = true }, label = { Text("سند قبض") })
                            FilterChip(selected = !receipt, onClick = { receipt = false }, label = { Text("سند صرف") })
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            AccPicker(if (receipt) "مقبوض من حساب" else "مصروف على حساب", accs, vacc, { vacc = it }, Modifier.weight(1f))
                            AccPicker("الصندوق", accounts, vbox, { vbox = it }, Modifier.weight(1f))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedTextField(vamt, { vamt = it }, label = { Text("المبلغ") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                            OutlinedTextField(vdate, { vdate = it }, label = { Text("التاريخ") }, singleLine = true, modifier = Modifier.width(130.dp))
                        }
                        OutlinedTextField(vdesc, { vdesc = it }, label = { Text("البيان") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Button(onClick = {
                            val a = vamt.replace(",", "").toDoubleOrNull() ?: 0.0
                            if (a > 0) mutate {
                                val ls = if (receipt) listOf(JLine(vbox, a, 0.0), JLine(vacc, 0.0, a)) else listOf(JLine(vacc, a, 0.0), JLine(vbox, 0.0, a))
                                AccRepo.addEntry(session, vdate, vdesc.ifBlank { if (receipt) "سند قبض" else "سند صرف" }, if (receipt) "receipt" else "payment", ls)
                                vamt = ""; vdesc = ""
                            }
                        }, shape = RoundedCornerShape(12.dp)) { Text("حفظ السند") }
                    }
                    inRange.filter { it.kind == "receipt" || it.kind == "payment" }.reversed().forEach { e -> EntryCard(e, ::nameOf) { mutate { AccRepo.deleteEntry(session, e.id) } } }
                }
                "ledger" -> {
                    var la by remember { mutableStateOf("cash") }
                    AccPicker("الحساب", accounts, la, { la = it }, Modifier.fillMaxWidth())
                    val a = byId[la]
                    if (a != null) {
                        val sign = if (AccEngine.debitNature(a.type)) 1 else -1
                        var run = 0.0
                        val rows = inRange.flatMap { e -> e.lines.filter { it.acc == la }.map { l -> run += sign * (l.debit - l.credit); Triple(e, l, run) } }
                        if (rows.isEmpty()) Text("لا حركات", fontSize = 13.sp, color = cs.onSurfaceVariant)
                        rows.reversed().take(300).forEach { (e, l, r) ->
                            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(cs.surface).padding(10.dp)) {
                                Column(Modifier.weight(1f)) { Text(e.desc, fontSize = 12.sp, maxLines = 2); Text(e.date, fontSize = 10.sp, color = cs.onSurfaceVariant) }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text((if (l.debit > 0) "مدين " + am(l.debit) else "دائن " + am(l.credit)), fontSize = 11.sp)
                                    Text("الرصيد " + am(r), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
                "trial" -> {
                    val rows = postable.mapNotNull { a -> bal[a.id]?.let { b -> if (b.debit != 0.0 || b.credit != 0.0) a to b else null } }
                    var tD = 0.0; var tC = 0.0
                    rows.forEach { (a, b) ->
                        val net = b.debit - b.credit
                        if (net > 0) tD += net else tC += -net
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(cs.surface).padding(10.dp)) {
                            Column(Modifier.weight(1f)) { Text(a.code + " " + a.name, fontSize = 12.sp); Text("حركة: مدين ${am(b.debit)} · دائن ${am(b.credit)}", fontSize = 10.sp, color = cs.onSurfaceVariant) }
                            Text(if (net > 0) "مدين " + am(net) else if (net < 0) "دائن " + am(-net) else "0", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                    Text("الإجمالي: مدين ${am(tD)} · دائن ${am(tC)} " + if (Math.abs(tD - tC) < 0.01) "✓ متوازن" else "⚠ غير متوازن", fontWeight = FontWeight.Bold, fontSize = 13.sp,
                        color = if (Math.abs(tD - tC) < 0.01) cs.primary else cs.error)
                }
                else -> {
                    fun sumType(t: String) = postable.filter { it.type == t }.sumOf { bal[it.id]?.balance ?: 0.0 }
                    val rev = sumType("revenue"); val expAll = sumType("expense"); val cogs = bal["cogs"]?.balance ?: 0.0
                    val profit = rev - expAll
                    StmtCard("قائمة الدخل") {
                        postable.filter { it.type == "revenue" }.forEach { a -> SRow(a.name + if (a.id == "salesret") " (خصم)" else "", if (a.id == "salesret") -(bal[a.id]?.balance ?: 0.0) else bal[a.id]?.balance ?: 0.0) }
                        SRow("صافي الإيرادات", rev, true)
                        postable.filter { it.type == "expense" }.forEach { a -> SRow(a.name, bal[a.id]?.balance ?: 0.0) }
                        SRow("إجمالي المصروفات", expAll, true)
                        SRow("مجمل الربح (بعد تكلفة البضاعة)", rev - cogs)
                        SRow(if (profit >= 0) "صافي الربح" else "صافي الخسارة", profit, true)
                    }
                    StmtCard("المركز المالي (الميزانية العمومية)") {
                        Text("الأصول", fontWeight = FontWeight.Bold, color = cs.primary, fontSize = 13.sp)
                        postable.filter { it.type == "asset" }.forEach { SRow(it.name, bal[it.id]?.balance ?: 0.0) }
                        SRow("إجمالي الأصول", sumType("asset"), true)
                        Text("الخصوم", fontWeight = FontWeight.Bold, color = cs.error, fontSize = 13.sp)
                        postable.filter { it.type == "liability" }.forEach { SRow(it.name, bal[it.id]?.balance ?: 0.0) }
                        SRow("إجمالي الخصوم", sumType("liability"), true)
                        Text("حقوق الملكية", fontWeight = FontWeight.Bold, color = cs.tertiary, fontSize = 13.sp)
                        postable.filter { it.type == "equity" }.forEach { SRow(it.name, bal[it.id]?.balance ?: 0.0) }
                        SRow("أرباح الفترة", profit)
                        SRow("إجمالي حقوق الملكية", sumType("equity") + profit, true)
                        SRow("الخصوم + حقوق الملكية", sumType("liability") + sumType("equity") + profit, true)
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun EntryCard(e: JEntry, nameOf: (String) -> String, onDelete: (() -> Unit)?) {
    val cs = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(cs.surface).padding(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(e.desc, Modifier.weight(1f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 2)
            Text((if (e.number.isNotEmpty()) e.number + " · " else "") + e.date + if (e.kind == "auto") " · تلقائي" else "", fontSize = 10.sp, color = cs.onSurfaceVariant)
            if (onDelete != null) IconButton(onClick = onDelete) { Icon(Icons.Filled.Delete, "حذف", tint = cs.error) }
        }
        e.lines.forEach { l ->
            Row { Text((if (l.credit > 0) "    " else "") + nameOf(l.acc), Modifier.weight(1f), fontSize = 11.sp); Text(if (l.debit > 0) am(l.debit) else "", Modifier.width(80.dp), fontSize = 11.sp); Text(if (l.credit > 0) am(l.credit) else "", Modifier.width(80.dp), fontSize = 11.sp) }
        }
    }
}

@Composable
private fun StmtCard(title: String, content: @Composable () -> Unit) {
    val cs = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.surface).padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, fontWeight = FontWeight.Bold, fontSize = 15.sp)
        content()
    }
}

@Composable
private fun SRow(l: String, v: Double, bold: Boolean = false) {
    Row(Modifier.fillMaxWidth().padding(top = if (bold) 4.dp else 0.dp)) {
        Text(l, Modifier.weight(1f), fontSize = 12.sp, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
        Text(am(v), fontSize = 12.sp, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
    }
}
