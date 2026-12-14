package com.mufakir.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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

private fun sf(v: Double) = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))
private fun jl(o: JSONObject?, k: String): List<JSONObject> { val a = o?.optJSONArray(k) ?: return emptyList(); return (0 until a.length()).mapNotNull { a.optJSONObject(it) } }

/** حركات الموردين (نفس utils/suppliers.ts): الاستلام يزيد الدين بقدر غير المدفوع، والتسديد والمرتجع ينقصانه. */
object SupplierRepo {
    fun effect(t: JSONObject) = if (t.optString("type") == "purchase") t.optDouble("total", 0.0) - t.optDouble("paid", 0.0) else -t.optDouble("total", 0.0)
    fun txnsOf(id: String, txns: List<JSONObject>) = txns.filter { it.optString("supplierId") == id }.sortedBy { it.optString("date") + it.optString("createdAt") }
    fun owed(s: JSONObject, txns: List<JSONObject>) = s.optDouble("openingDebt", 0.0) + txnsOf(s.optString("id"), txns).sumOf { effect(it) }
    private fun newId(p: String) = p + "_" + System.currentTimeMillis() + "_" + (1000..99999).random().toString(36)

    suspend fun saveSupplier(s: Session, id: String?, company: String, name: String, phone: String, address: String, opening: Double) {
        if (company.isBlank()) throw CloudException("اكتب اسم الشركة/المورد.")
        val tx = Tx(s).init(); val st = tx.settings()
        val a = st.optJSONArray("suppliers") ?: JSONArray().also { st.put("suppliers", it) }
        var o: JSONObject? = null
        if (id != null) for (i in 0 until a.length()) { val x = a.optJSONObject(i); if (x?.optString("id") == id) o = x }
        val iso = isoNow()
        if (o == null) { o = JSONObject().put("id", newId("sup")).put("reps", JSONArray()).put("createdAt", iso); a.put(o) }
        o.put("company", company.trim()).put("name", name.trim()).put("phone", phone.trim()).put("address", address.trim()).put("openingDebt", opening).put("updatedAt", iso)
        tx.settingsChanged(); tx.commit()
    }

    /** استلام بضاعة: يُسجَّل في supplierTxns ويُضاف إلى المخزن (وتحديث سعر الشراء اختيارياً). */
    suspend fun purchase(s: Session, supId: String, date: String, invoiceNo: String, total: Double, paid: Double, notes: String,
                         items: List<Triple<Prod, Double, Double>>, updateCost: Boolean) {
        val tx = Tx(s).init(); val st = tx.settings()
        val iso = isoNow()
        val its = JSONArray()
        var sum = 0.0
        for ((p, qty, cost) in items) {
            if (qty <= 0) continue
            val line = Math.round(qty * cost * 1000) / 1000.0; sum += line
            its.put(JSONObject().put("productId", p.id).put("name", p.name).put("pieces", qty).put("qty", qty).put("unitLabel", "قطعة").put("unitCost", cost).put("total", line))
            val o = tx.find("products", p.id) ?: continue
            o.put("stock", Math.max(0.0, Math.round((o.optDouble("stock", 0.0) + qty) * 1000) / 1000.0)).put("updatedAt", iso)
            if (updateCost && cost > 0) o.put("costPrice", cost)
            tx.touch("products", o)
        }
        val tot = if (total > 0) total else sum
        if (!(tot > 0)) throw CloudException("أدخل إجمالي القائمة أو موادها.")
        val a = st.optJSONArray("supplierTxns") ?: JSONArray().also { st.put("supplierTxns", it) }
        val t = JSONObject().put("id", newId("st")).put("supplierId", supId).put("type", "purchase").put("date", date).put("total", tot)
            .put("paid", Math.min(Math.max(0.0, paid), tot)).put("createdAt", iso)
        if (invoiceNo.isNotBlank()) t.put("invoiceNo", invoiceNo.trim())
        if (notes.isNotBlank()) t.put("notes", notes.trim())
        if (its.length() > 0) t.put("items", its)
        a.put(t)
        tx.settingsChanged(); tx.commit()
    }

    suspend fun payment(s: Session, supId: String, date: String, amount: Double, notes: String) {
        if (!(amount > 0)) throw CloudException("أدخل مبلغاً صحيحاً.")
        val tx = Tx(s).init(); val st = tx.settings()
        val a = st.optJSONArray("supplierTxns") ?: JSONArray().also { st.put("supplierTxns", it) }
        var n = 0; for (i in 0 until a.length()) if (a.optJSONObject(i)?.optString("type") == "payment") n++
        val t = JSONObject().put("id", newId("st")).put("supplierId", supId).put("type", "payment").put("date", date).put("total", amount)
            .put("receiptNo", "SP-" + (n + 1).toString().padStart(4, '0')).put("createdAt", isoNow())
        if (notes.isNotBlank()) t.put("notes", notes.trim())
        a.put(t)
        tx.settingsChanged(); tx.commit()
    }

    suspend fun deletePayment(s: Session, txnId: String) {
        val tx = Tx(s).init(); val st = tx.settings()
        val old = st.optJSONArray("supplierTxns") ?: JSONArray(); val na = JSONArray()
        for (i in 0 until old.length()) { val x = old.optJSONObject(i); if (!(x?.optString("id") == txnId && x.optString("type") == "payment")) na.put(old.get(i)) }
        st.put("supplierTxns", na); tx.settingsChanged(); tx.tombSetting("supplierTxns", txnId); tx.commit()
    }
}

@Composable
fun SuppliersScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val st = sm?.settingsRaw ?: JSONObject()
    val sups = jl(st, "suppliers")
    val txns = jl(st, "supplierTxns")
    var open by remember { mutableStateOf<String?>(null) }
    var editSup by remember { mutableStateOf<JSONObject?>(null) }
    var addSup by remember { mutableStateOf(false) }
    var mode by remember { mutableStateOf("") } // purchase | payment
    var err by remember { mutableStateOf<String?>(null) }
    val cur = sups.firstOrNull { it.optString("id") == open }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { if (cur != null) open = null else onBack() }) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text(cur?.optString("company") ?: "الموردون", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            if (cur == null) FilledTonalButton(onClick = { addSup = true }, shape = RoundedCornerShape(14.dp)) { Icon(Icons.Filled.Add, null); Spacer(Modifier.size(4.dp)); Text("مورد") }
        }
        if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
        if (cur == null) {
            val total = sups.sumOf { SupplierRepo.owed(it, txns) }
            Text("إجمالي ما علينا للموردين: " + sf(total) + " د.ع", fontSize = 13.sp, color = cs.onSurfaceVariant)
            if (sups.isEmpty()) Text("لا يوجد موردون بعد.", color = cs.onSurfaceVariant, fontSize = 13.sp)
            sups.sortedByDescending { SupplierRepo.owed(it, txns) }.forEach { s ->
                val o = SupplierRepo.owed(s, txns)
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).clickable { open = s.optString("id") }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(s.optString("company"), fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text(listOf(s.optString("name"), s.optString("phone")).filter { it.isNotEmpty() }.joinToString(" · "), fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                    Text(sf(o), fontWeight = FontWeight.Bold, color = if (o > 0) cs.error else cs.primary)
                }
            }
        } else {
            val o = SupplierRepo.owed(cur, txns)
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.primaryContainer).padding(14.dp)) {
                Text(if (o >= 0) "علينا له" else "لنا رصيد عنده", fontSize = 12.sp, color = cs.onPrimaryContainer)
                Text(sf(Math.abs(o)) + " د.ع", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = cs.onPrimaryContainer)
                Text(listOf(cur.optString("name"), cur.optString("phone"), cur.optString("address")).filter { it.isNotEmpty() }.joinToString(" · "), fontSize = 12.sp, color = cs.onPrimaryContainer)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilledTonalButton(onClick = { mode = "purchase" }) { Text("استلام بضاعة") }
                FilledTonalButton(onClick = { mode = "payment" }) { Text("تسديد") }
                TextButton(onClick = { editSup = cur }) { Text("تعديل") }
            }
            var run = cur.optDouble("openingDebt", 0.0)
            if (run != 0.0) Text("دين سابق: " + sf(run), fontSize = 12.sp, color = cs.onSurfaceVariant)
            val rows = SupplierRepo.txnsOf(cur.optString("id"), txns).map { t -> run += SupplierRepo.effect(t); t to run }
            rows.reversed().forEach { (t, bal) ->
                val type = t.optString("type")
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(cs.surface).padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(when (type) { "purchase" -> "استلام بضاعة" + (if (t.optString("invoiceNo").isNotEmpty()) " #" + t.optString("invoiceNo") else ""); "payment" -> "تسديد " + t.optString("receiptNo"); else -> "مرتجع للمورد" },
                            fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Text(t.optString("date") + (if (type == "purchase") " · الإجمالي ${sf(t.optDouble("total"))} · المدفوع ${sf(t.optDouble("paid"))}" else "") +
                            (if (t.optString("notes").isNotEmpty()) " · " + t.optString("notes") else ""), fontSize = 11.sp, color = cs.onSurfaceVariant)
                        jl(t, "items").take(6).forEach { Text("• " + it.optString("name") + " × " + sf(it.optDouble("pieces")) + " = " + sf(it.optDouble("total")), fontSize = 11.sp) }
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text((if (type == "purchase") "" else "−") + sf(if (type == "purchase") t.optDouble("total") else t.optDouble("total")), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        Text("الرصيد " + sf(bal), fontSize = 11.sp, color = cs.onSurfaceVariant)
                        if (type == "payment") IconButton(onClick = { scope.launch { try { SupplierRepo.deletePayment(session, t.optString("id")); onChanged() } catch (e: Exception) { err = e.msg } } }) { Icon(Icons.Filled.Delete, "حذف", tint = cs.error) }
                    }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }

    if (addSup || editSup != null) {
        val e = editSup
        var company by remember { mutableStateOf(e?.optString("company") ?: "") }
        var name by remember { mutableStateOf(e?.optString("name") ?: "") }
        var phone by remember { mutableStateOf(e?.optString("phone") ?: "") }
        var address by remember { mutableStateOf(e?.optString("address") ?: "") }
        var opening by remember { mutableStateOf(e?.optDouble("openingDebt", 0.0)?.takeIf { it != 0.0 }?.let { Math.round(it).toString() } ?: "") }
        var busy by remember { mutableStateOf(false) }
        val close = { addSup = false; editSup = null }
        AlertDialog(
            onDismissRequest = { if (!busy) close() },
            title = { Text(if (e == null) "مورد جديد" else "تعديل المورد", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(company, { company = it }, label = { Text("الشركة / المورد") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(name, { name = it }, label = { Text("المسؤول") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(phone, { phone = it }, label = { Text("الهاتف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(address, { address = it }, label = { Text("العنوان") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(opening, { opening = it }, label = { Text("دين سابق علينا له") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch { try { SupplierRepo.saveSupplier(session, e?.optString("id"), company, name, phone, address, opening.replace(",", "").toDoubleOrNull() ?: 0.0); close(); onChanged() } catch (x: Exception) { err = x.msg }; busy = false }
                }) { Text("حفظ") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = close) { Text("إلغاء") } },
        )
    }

    if (mode.isNotEmpty() && cur != null) {
        val purchase = mode == "purchase"
        var date by remember { mutableStateOf(todayStr()) }
        var total by remember { mutableStateOf("") }
        var paid by remember { mutableStateOf("") }
        var invNo by remember { mutableStateOf("") }
        var notes by remember { mutableStateOf("") }
        var q by remember { mutableStateOf("") }
        var updateCost by remember { mutableStateOf(true) }
        val lines = remember { mutableStateListOf<Triple<Prod, String, String>>() }
        var busy by remember { mutableStateOf(false) }
        var e2 by remember { mutableStateOf<String?>(null) }
        val kb = KeyboardOptions(keyboardType = KeyboardType.Decimal)
        val products = sm?.items ?: emptyList()
        val hits = if (q.trim().length < 2) emptyList() else products.filter { it.name.contains(q.trim(), true) || it.code == q.trim() }.take(6)
        val linesSum = lines.sumOf { (it.second.toDoubleOrNull() ?: 0.0) * (it.third.toDoubleOrNull() ?: 0.0) }
        AlertDialog(
            onDismissRequest = { if (!busy) mode = "" },
            title = { Text(if (purchase) "استلام بضاعة من ${cur.optString("company")}" else "تسديد للمورد", fontSize = 15.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(date, { date = it }, label = { Text("التاريخ") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (purchase) {
                        OutlinedTextField(invNo, { invNo = it }, label = { Text("رقم قائمة المورد (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Text("المواد المستلمة (تُضاف إلى المخزن) — اختياري", fontSize = 12.sp, color = cs.onSurfaceVariant)
                        OutlinedTextField(q, { q = it }, label = { Text("ابحث عن مادة لإضافتها") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        hits.forEach { p -> Text(p.name + " · شراء " + sf(p.cost), Modifier.fillMaxWidth().clickable { lines.add(Triple(p, "", if (p.cost > 0) Math.round(p.cost).toString() else "")); q = "" }.padding(vertical = 6.dp), fontSize = 13.sp, color = cs.primary) }
                        lines.forEachIndexed { i, l ->
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(l.first.name, Modifier.weight(1f), fontSize = 12.sp, maxLines = 2)
                                OutlinedTextField(l.second, { v -> lines[i] = l.copy(second = v) }, label = { Text("قطع") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.width(70.dp))
                                OutlinedTextField(l.third, { v -> lines[i] = l.copy(third = v) }, label = { Text("سعر") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.width(80.dp))
                                IconButton(onClick = { lines.removeAt(i) }) { Icon(Icons.Filled.Delete, "حذف") }
                            }
                        }
                        if (lines.isNotEmpty()) {
                            Text("مجموع المواد: " + sf(linesSum), fontSize = 12.sp)
                            Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(checked = updateCost, onCheckedChange = { updateCost = it }); Text("تحديث سعر الشراء للمواد", fontSize = 12.sp) }
                        }
                        OutlinedTextField(total, { total = it }, label = { Text("إجمالي القائمة" + if (lines.isNotEmpty()) " (فارغ = مجموع المواد)" else "") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(paid, { paid = it }, label = { Text("المدفوع وقت الاستلام") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.fillMaxWidth())
                    } else {
                        OutlinedTextField(total, { total = it }, label = { Text("المبلغ المسدَّد") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.fillMaxWidth())
                    }
                    OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظة (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (e2 != null) Text(e2!!, color = cs.error, fontSize = 12.sp)
                }
            },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    busy = true; e2 = null
                    scope.launch {
                        try {
                            val t = total.replace(",", "").toDoubleOrNull() ?: 0.0
                            if (purchase) SupplierRepo.purchase(session, cur.optString("id"), date.trim(), invNo, t, paid.replace(",", "").toDoubleOrNull() ?: 0.0, notes,
                                lines.map { Triple(it.first, it.second.toDoubleOrNull() ?: 0.0, it.third.toDoubleOrNull() ?: 0.0) }, updateCost)
                            else SupplierRepo.payment(session, cur.optString("id"), date.trim(), t, notes)
                            mode = ""; onChanged()
                        } catch (x: Exception) { e2 = x.msg }
                        busy = false
                    }
                }) { Text(if (busy) "جارٍ الحفظ…" else "حفظ") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = { mode = "" }) { Text("إلغاء") } },
        )
    }
}
