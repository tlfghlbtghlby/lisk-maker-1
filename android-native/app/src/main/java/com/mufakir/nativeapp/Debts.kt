package com.mufakir.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

private fun m(v: Double): String = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

@Composable
fun DebtsScreen(session: Session, customers: List<Cust>, invoices: List<Inv>, payments: List<Pay>, entries: List<DebtEntry>, loading: Boolean, onChanged: () -> Unit, shiftName: Map<String, String> = emptyMap()) {
    val cs = MaterialTheme.colorScheme
    var q by remember { mutableStateOf("") }
    var onlyDebt by remember { mutableStateOf(true) }
    var sel by remember { mutableStateOf<Cust?>(null) }
    var adding by remember { mutableStateOf(false) }
    val sortCtx = androidx.compose.ui.platform.LocalContext.current
    // ترتيب الزبائن خاص بهذا الجهاز ويُحفظ محلياً
    var sort by remember { mutableStateOf(sortCtx.getSharedPreferences("mufakir_local", 0).getString("cust_sort", "debt") ?: "debt") }
    androidx.compose.runtime.LaunchedEffect(sort) { sortCtx.getSharedPreferences("mufakir_local", 0).edit().putString("cust_sort", sort).apply() }
    val shown = remember(customers, invoices, q, onlyDebt, sort) {
        val t = q.trim().lowercase()
        val l = customers.filter { (!onlyDebt || it.debt > 0) && (t.isEmpty() || it.name.lowercase().contains(t) || it.phone.contains(t)) }
        when (sort) {
            "name" -> l.sortedBy { it.name }
            "recent" -> { val last = HashMap<String, String>(); invoices.forEach { i -> if (i.customerId.isNotEmpty() && i.date > (last[i.customerId] ?: "")) last[i.customerId] = i.date }
                l.sortedByDescending { last[it.id] ?: it.created } }
            "added" -> l.sortedByDescending { it.created }
            else -> l.sortedByDescending { it.debt }
        }
    }
    val totalDebt = customers.filter { it.debt > 0 }.sumOf { it.debt }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(16.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("الديون والعملاء", Modifier.weight(1f), fontSize = 22.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            FilledTonalButton(onClick = { adding = true }, shape = RoundedCornerShape(16.dp)) { Icon(Icons.Filled.Add, null); Spacer(Modifier.size(4.dp)); Text("زبون") }
        }
        Text("إجمالي الديون: " + m(totalDebt) + " د.ع", fontSize = 13.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            q, { q = it }, singleLine = true, placeholder = { Text("ابحث بالاسم أو الهاتف") },
            leadingIcon = { Icon(Icons.Filled.Search, null) },
            trailingIcon = { if (q.isNotEmpty()) IconButton(onClick = { q = "" }) { Icon(Icons.Filled.Close, "مسح") } },
            shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth(),
        )
        Row(Modifier.padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = onlyDebt, onClick = { onlyDebt = true }, label = { Text("المدينون (${customers.count { it.debt > 0 }})") })
            FilterChip(selected = !onlyDebt, onClick = { onlyDebt = false }, label = { Text("الكل (${customers.size})") })
        }
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("debt" to "الأكثر ديناً", "name" to "الاسم", "recent" to "الأحدث تعاملاً", "added" to "تاريخ الإضافة").forEach { (k, t) ->
                FilterChip(selected = sort == k, onClick = { sort = k }, label = { Text(t) })
            }
        }
        if (shown.isEmpty()) Text(if (loading) "جارٍ التحميل…" else "لا يوجد زبائن", fontSize = 13.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(vertical = 24.dp))
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(shown, key = { it.id }) { c ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.surface).clickable { sel = c }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(c.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface)
                        if (c.phone.isNotEmpty()) Text(c.phone, fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                    Text(m(c.debt), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = if (c.debt > 0) cs.error else cs.primary)
                }
            }
        }
    }
    sel?.let { c -> CustomerDialog(session, c, invoices.filter { it.customerId == c.id }, payments.filter { it.customerId == c.id }, entries.filter { it.customerId == c.id }, shiftName, onDone = { sel = null; onChanged() }, onClose = { sel = null }) }
    if (adding) AddCustomerDialog(session, onDone = { adding = false; onChanged() }, onClose = { adding = false })
}

private fun waNumber(p: String): String {
    var d = p.filter { it.isDigit() }
    if (d.startsWith("00")) d = d.substring(2)
    else if (d.startsWith("0")) d = "964" + d.substring(1)
    return d
}

private data class StRow(val date: String, val what: String, val amt: Double, val bal: Double, val voided: Boolean = false, val emp: String = "")

/** كشف زمني: رصيد افتتاحي = رصيد الزبون الحالي − مجموع الحركات، ثم كل حركة برصيدها بعدها (الدفعات الملغاة تظهر «ملغى» بلا أثر). */
private fun statementRows(c: Cust, invs: List<Inv>, pays: List<Pay>, ents: List<DebtEntry>, shiftName: Map<String, String> = emptyMap()): List<StRow> {
    data class Ev(val date: String, val what: String, val amt: Double, val voided: Boolean = false, val emp: String = "")
    val ev = ArrayList<Ev>()
    invs.forEach { val d = it.debtAfter - it.debtBefore; if (d > 0.0001) ev.add(Ev(it.date.take(16).replace('T', ' '), "قائمة " + it.number.takeLast(9), d, false, shiftName[it.shiftId] ?: "")) }
    ents.forEach { ev.add(Ev(it.date.take(16).replace('T', ' '), "دين يدوي " + it.notes, it.amount, false, it.employee)) }
    pays.forEach { ev.add(Ev(it.date.take(16).replace('T', ' '), "دفعة " + it.receipt, -it.amount, it.voided, it.employee)) }
    ev.sortBy { it.date }
    val open = c.debt - ev.filter { !it.voided }.sumOf { it.amt }
    var bal = open
    val out = ArrayList<StRow>()
    if (Math.abs(open) > 0.5) out.add(StRow("", "رصيد سابق", open, open))
    ev.forEach { if (!it.voided) bal += it.amt; out.add(StRow(it.date, it.what, it.amt, bal, it.voided, it.emp)) }
    return out
}

private fun statementLine(r: StRow) = (if (r.date.isEmpty()) "" else r.date + " · ") + r.what + (if (r.voided) " (ملغى)" else "") + " · " +
    (if (r.amt >= 0) "+" else "−") + m(Math.abs(r.amt)) + (if (r.voided) "" else " ← " + m(r.bal)) + (if (r.emp.isEmpty()) "" else " · الموظف: " + r.emp)

@Composable
private fun CustomerDialog(session: Session, c: Cust, invs: List<Inv>, pays: List<Pay>, ents: List<DebtEntry>, shiftName: Map<String, String>, onDone: () -> Unit, onClose: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf("main") }
    var amount by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    val picked = remember { androidx.compose.runtime.mutableStateMapOf<String, String>() }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    var emp by remember { mutableStateOf("") }
    var empCfg by remember { mutableStateOf<EmpConfig?>(null) }
    androidx.compose.runtime.LaunchedEffect(Unit) { empCfg = loadEmpConfig(session) }
    val kbD = KeyboardOptions(keyboardType = KeyboardType.Decimal)
    val open = invs.filter { it.remaining > 0 && it.status != "returned" }

    fun run(block: suspend () -> Unit) {
        if ((mode == "pay" || mode == "manual" || mode == "alloc") && empCfg != null && empCfg!!.mode != "off" && emp.isBlank()) { err = "اختر أو اكتب اسم الموظف"; return }
        busy = true; err = null
        scope.launch { try { block(); onDone() } catch (e: Exception) { err = e.msg }; busy = false }
    }
    fun send(text: String, wa: Boolean) {
        try {
            val i = if (wa && c.phone.isNotBlank())
                android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("https://wa.me/" + waNumber(c.phone) + "?text=" + android.net.Uri.encode(text)))
            else android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT, text), "مشاركة")
            ctx.startActivity(i)
        } catch (e: Exception) { err = "تعذر فتح التطبيق." }
    }
    val stRows = remember(invs, pays, ents, c.debt, shiftName) { statementRows(c, invs, pays, ents, shiftName) }
    var newestFirst by remember { mutableStateOf(true) }
    var cFrom by remember { mutableStateOf("") }
    var cTo by remember { mutableStateOf("") }
    val stRange = if (cFrom.isEmpty()) stRows else stRows.filter { it.date.isNotEmpty() && it.date.take(16) >= cFrom && it.date.take(16) <= cTo }
    val stShown = if (newestFirst) stRange.asReversed() else stRange
    val stText = "كشف حساب: ${c.name}" + (if (cFrom.isEmpty()) "" else "\nمن $cFrom إلى $cTo") + "\n" + stRange.joinToString("\n") { statementLine(it) } + "\nالرصيد الحالي: " + m(c.debt) + " د.ع"

    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text(c.name, fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (c.phone.isNotEmpty()) Text(c.phone, fontSize = 12.sp, color = cs.onSurfaceVariant)
                Text("الدين الحالي: " + m(c.debt) + " د.ع", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = if (c.debt > 0) cs.error else cs.primary)
                if (mode == "main") {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (LocalPerms.current.can("canReceiveDebtPayment")) FilledTonalButton(onClick = { mode = "pay" }, shape = RoundedCornerShape(12.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp)) { Text("دفعة", fontSize = 12.sp) }
                        FilledTonalButton(onClick = { mode = "alloc"; picked.clear() }, shape = RoundedCornerShape(12.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp)) { Text("تسديد قوائم", fontSize = 12.sp) }
                        FilledTonalButton(onClick = { mode = "manual" }, shape = RoundedCornerShape(12.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp)) { Text("دين يدوي", fontSize = 12.sp) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilledTonalButton(onClick = { mode = "stmt" }, shape = RoundedCornerShape(12.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp)) { Text("كشف حساب", fontSize = 12.sp) }
                        FilledTonalButton(onClick = { send("مرحباً " + c.name + "، رصيدك الحالي لدى " + session.storeName + ": " + m(c.debt) + " د.ع", true) }, shape = RoundedCornerShape(12.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp)) { Text("تذكير واتساب", fontSize = 12.sp) }
                    }
                    if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
                    if (pays.isNotEmpty()) {
                        Text("آخر الدفعات", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
                        pays.take(5).forEach { p ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(p.date.take(10) + " · " + m(p.amount) + (if (p.voided) " (ملغى)" else ""), Modifier.weight(1f), fontSize = 12.sp,
                                    color = if (p.voided) cs.onSurfaceVariant else cs.onSurface)
                                if (!p.voided) TextButton(enabled = !busy, onClick = { run { Ops.voidPayment(session, p.id) } }) { Text("إلغاء", color = cs.error, fontSize = 11.sp) }
                            }
                        }
                    }
                    if (ents.isNotEmpty()) {
                        Text("ديون يدوية", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
                        ents.take(5).forEach { e ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(e.date.take(10) + " · " + m(e.amount) + (if (e.notes.isNotEmpty()) " · " + e.notes else ""), Modifier.weight(1f), fontSize = 12.sp)
                                TextButton(enabled = !busy, onClick = { run { Ops.deleteManualDebt(session, e.id) } }) { Text("حذف", color = cs.error, fontSize = 11.sp) }
                            }
                        }
                    }
                    if (invs.isNotEmpty()) {
                        Text("آخر قوائمه", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
                        invs.take(6).forEach { Text(it.date + " · " + m(it.total) + (if (it.remaining > 0) "  (باقي " + m(it.remaining) + ")" else ""), fontSize = 11.sp, color = cs.onSurfaceVariant) }
                    }
                }
                if (mode == "pay") {
                    OutlinedTextField(amount, { amount = it }, label = { Text("مبلغ الدفعة") }, singleLine = true, keyboardOptions = kbD, modifier = Modifier.fillMaxWidth())
                    EmployeeField(empCfg, "اسم الموظف المستلم", emp) { emp = it }
                    OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظة (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
                if (mode == "manual") {
                    OutlinedTextField(amount, { amount = it }, label = { Text("مبلغ الدين") }, singleLine = true, keyboardOptions = kbD, modifier = Modifier.fillMaxWidth())
                    EmployeeField(empCfg, "اسم الموظف الذي أضاف الدين", emp) { emp = it }
                    OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظة (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
                if (mode == "alloc") {
                    if (open.isEmpty()) Text("لا توجد قوائم عليها باقٍ.", fontSize = 12.sp, color = cs.onSurfaceVariant)
                    open.forEach { iv ->
                        val on = picked.containsKey(iv.id)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            androidx.compose.material3.Checkbox(checked = on, onCheckedChange = { if (it) picked[iv.id] = m(iv.remaining).replace(",", "") else picked.remove(iv.id) })
                            Column(Modifier.weight(1f)) {
                                Text(iv.number.takeLast(9) + " · " + iv.date.take(10), fontSize = 12.sp)
                                Text("الباقي " + m(iv.remaining), fontSize = 11.sp, color = cs.onSurfaceVariant)
                            }
                            if (on) OutlinedTextField(picked[iv.id] ?: "", { picked[iv.id] = it }, singleLine = true, keyboardOptions = kbD, modifier = Modifier.width(110.dp))
                        }
                    }
                    EmployeeField(empCfg, "اسم الموظف المستلم", emp) { emp = it }
                    OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظة (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
                if (mode == "stmt") {
                    if (stRows.isEmpty()) Text("لا توجد حركات.", fontSize = 12.sp, color = cs.onSurfaceVariant)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        TextButton(onClick = { newestFirst = !newestFirst }) { Text(if (newestFirst) "الأحدث أولاً ⇅" else "الأقدم أولاً ⇅", fontSize = 12.sp) }
                        CustomRangeChip(cFrom, cTo, cFrom.isNotEmpty()) { f, t -> cFrom = f; cTo = t }
                        if (cFrom.isNotEmpty()) TextButton(onClick = { cFrom = ""; cTo = "" }) { Text("كل الفترات", fontSize = 12.sp) }
                    }
                    stShown.forEach { r ->
                        Column(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                            Text((if (r.date.isEmpty()) "" else r.date + " · ") + r.what + (if (r.voided) " (ملغى)" else ""), fontSize = 12.sp,
                                color = if (r.voided) cs.onSurfaceVariant else cs.onSurface, textDecoration = if (r.voided) androidx.compose.ui.text.style.TextDecoration.LineThrough else null)
                            Text((if (r.amt >= 0) "+" else "−") + m(Math.abs(r.amt)) + (if (r.voided) "" else "   الرصيد بعدها: " + m(r.bal)) + (if (r.emp.isEmpty()) "" else "   ·   الموظف: " + r.emp), fontSize = 11.sp,
                                color = if (r.amt >= 0) cs.error else cs.primary, fontWeight = FontWeight.Bold)
                        }
                    }
                    Text("الرصيد الحالي: " + m(c.debt) + " د.ع", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilledTonalButton(onClick = { send(stText, true) }, shape = RoundedCornerShape(12.dp)) { Text("واتساب", fontSize = 12.sp) }
                        FilledTonalButton(onClick = { send(stText, false) }, shape = RoundedCornerShape(12.dp)) { Text("مشاركة", fontSize = 12.sp) }
                    }
                }
                if (mode != "main" && err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
            }
        },
        confirmButton = {
            when (mode) {
                "pay" -> TextButton(enabled = !busy, onClick = { run { Ops.recordPayment(session, c, amount.replace(",", "").toDoubleOrNull() ?: 0.0, notes, emp) } }) { Text(if (busy) "جارٍ الحفظ…" else "تسجيل الدفعة") }
                "manual" -> TextButton(enabled = !busy, onClick = { run { Ops.addManualDebt(session, c, amount.replace(",", "").toDoubleOrNull() ?: 0.0, notes, emp) } }) { Text(if (busy) "جارٍ الحفظ…" else "إضافة الدين") }
                "alloc" -> TextButton(enabled = !busy && picked.isNotEmpty(), onClick = {
                    run {
                        val al = open.filter { picked.containsKey(it.id) }.map { it to (picked[it.id]!!.replace(",", "").toDoubleOrNull() ?: 0.0) }
                        Ops.payInvoices(session, c, al, notes, emp)
                    }
                }) { Text(if (busy) "جارٍ الحفظ…" else "تسديد") }
                else -> TextButton(onClick = onClose) { Text("إغلاق") }
            }
        },
        dismissButton = { if (mode != "main") TextButton(enabled = !busy, onClick = { mode = "main"; err = null }) { Text("رجوع") } },
    )
}

@Composable
private fun AddCustomerDialog(session: Session, onDone: () -> Unit, onClose: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text("زبون جديد", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("الاسم") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(phone, { phone = it }, label = { Text("الهاتف") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
                if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch {
                    try { StoreRepo.addCustomer(session, name, phone); onDone() } catch (e: Exception) { err = e.msg }
                    busy = false
                }
            }) { Text("حفظ") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إلغاء") } },
    )
}

@Composable
fun InvoicesScreen(session: Session, invoices: List<Inv>, onBack: () -> Unit, onChanged: () -> Unit, store: String = "", footer: String = "") {
    val cs = MaterialTheme.colorScheme
    var q by remember { mutableStateOf("") }
    var sel by remember { mutableStateOf<Inv?>(null) }
    var returning by remember { mutableStateOf<Inv?>(null) }
    var printing by remember { mutableStateOf<Inv?>(null) }
    var editing by remember { mutableStateOf<Inv?>(null) }
    var deleting by remember { mutableStateOf<Inv?>(null) }
    var copying by remember { mutableStateOf<Inv?>(null) }
    var sort by remember { mutableStateOf("new") }
    val shown = remember(invoices, q, sort) {
        val t = q.trim().lowercase()
        val l = if (t.isEmpty()) invoices else invoices.filter { it.number.lowercase().contains(t) || it.customerName.lowercase().contains(t) }
        when (sort) {
            "old" -> l.sortedBy { it.iso.ifEmpty { it.date } }
            "total" -> l.sortedByDescending { it.total }
            "rem" -> l.sortedByDescending { it.remaining }
            "name" -> l.sortedBy { it.customerName }
            else -> l.sortedByDescending { it.iso.ifEmpty { it.date } }
        }.take(400)
    }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("سجل القوائم", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        OutlinedTextField(q, { q = it }, singleLine = true, placeholder = { Text("رقم القائمة أو اسم الزبون") }, leadingIcon = { Icon(Icons.Filled.Search, null) }, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("new" to "الأحدث", "old" to "الأقدم", "total" to "الأكبر مبلغاً", "rem" to "الأكثر متبقياً", "name" to "اسم الزبون").forEach { (k, t) ->
                FilterChip(selected = sort == k, onClick = { sort = k }, label = { Text(t) })
            }
        }
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(shown, key = { it.id + it.number }) { i ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).clickable { sel = i }.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(i.number.takeLast(9) + " · " + i.customerName, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface, maxLines = 1)
                        Text(i.date + (if (i.credit) " · آجل" else " · نقدي"), fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(m(i.total), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
                        if (i.remaining > 0) Text("باقي " + m(i.remaining), fontSize = 11.sp, color = cs.error)
                    }
                }
            }
        }
    }
    sel?.let { i ->
        AlertDialog(
            onDismissRequest = { sel = null },
            title = { Text(i.number, fontSize = 14.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(i.customerName + " · " + i.date, fontSize = 12.sp, color = cs.onSurfaceVariant)
                    i.lines.forEach { Text(it, fontSize = 13.sp) }
                    if (i.discount > 0) Text("الخصم: " + m(i.discount), fontSize = 12.sp)
                    Text("الإجمالي: " + m(i.total) + " د.ع", fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    Text("المدفوع: " + m(i.paid), fontSize = 12.sp)
                    if (i.remaining > 0) Text("الباقي: " + m(i.remaining), fontSize = 12.sp, color = cs.error)
                }
            },
            confirmButton = { Row { 
                if (i.status != "returned" && LocalPerms.current.can("canEditInvoice")) TextButton(onClick = { editing = i; sel = null }) { Text("تعديل") }
                if (LocalPerms.current.can("canDeleteInvoice")) TextButton(onClick = { deleting = i; sel = null }) { Text("حذف", color = cs.error) }
                TextButton(onClick = { printing = i; sel = null }) { Text("طباعة") }
                TextButton(onClick = { copying = i; sel = null }) { Text("نسخ") } } },
            dismissButton = { Row { if (i.status != "returned" && LocalPerms.current.can("canReturnInvoice")) TextButton(onClick = { returning = i; sel = null }) { Text("إرجاع") }; TextButton(onClick = { sel = null }) { Text("إغلاق") } } },
        )
    }
    editing?.let { iv -> InvoiceEditDialog(session, iv, onDone = { editing = null; onChanged() }, onClose = { editing = null }) }
    copying?.let { iv -> CopyListDialog(iv.items.filter { !it.gift && it.qty > 0 }.map { CopyLine("", it.name, it.qty) }, store.ifEmpty { "محل" }, onDone = { copying = null }, onClose = { copying = null }) }
    deleting?.let { iv -> InvoiceDeleteDialog(session, iv, onDone = { deleting = null; onChanged() }, onClose = { deleting = null }) }
    printing?.let { iv -> ReceiptDialog(iv, store.ifEmpty { session.storeName }, footer, onClose = { printing = null }) }
    returning?.let { iv -> ReturnDialog(session, iv, onDone = { returning = null; onChanged() }, onClose = { returning = null }) }
}

@Composable
private fun ReturnDialog(session: Session, iv: Inv, onDone: () -> Unit, onClose: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val qs = remember { androidx.compose.runtime.mutableStateMapOf<Int, String>() }
    var reason by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text("إرجاع مواد — " + iv.number.takeLast(9), fontSize = 14.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                iv.items.forEach { it ->
                    val left = it.qty - it.returned
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(it.name, fontSize = 12.sp, maxLines = 2)
                            Text("المتاح للإرجاع: " + it.fmt(left), fontSize = 10.sp, color = cs.onSurfaceVariant)
                        }
                        if (left > 0 && it.cap > 0) {
                            // مادة بكراتين: حقلان (كرتون | قطعة) والمجموع يُحوَّل لوحدة السطر
                            val sp = it.split(qs[it.idx]?.toDoubleOrNull() ?: 0.0)
                            val kbi = KeyboardOptions(keyboardType = KeyboardType.Number)
                            fun put(c: Long, pc: Long) { val v = Math.min(it.join(c, pc), left); qs[it.idx] = if (v <= 0.0) "" else v.toString() }
                            OutlinedTextField(if (sp.first > 0) sp.first.toString() else "", { v -> put(v.toLongOrNull() ?: 0L, sp.second) }, singleLine = true, placeholder = { Text("كرتون") }, keyboardOptions = kbi, modifier = Modifier.width(76.dp))
                            Spacer(Modifier.width(4.dp))
                            OutlinedTextField(if (sp.second > 0) sp.second.toString() else "", { v -> put(sp.first, v.toLongOrNull() ?: 0L) }, singleLine = true, placeholder = { Text("قطعة") }, keyboardOptions = kbi, modifier = Modifier.width(76.dp))
                        } else if (left > 0) OutlinedTextField(qs[it.idx] ?: "", { v -> qs[it.idx] = v }, singleLine = true, placeholder = { Text("0") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.width(90.dp))
                    }
                }
                OutlinedTextField(reason, { reason = it }, label = { Text("السبب (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch {
                    try {
                        val map = qs.mapNotNull { (k, v) -> v.replace(",", "").toDoubleOrNull()?.let { k to it } }.toMap()
                        Ops.returnItems(session, iv.id, map, reason); onDone()
                    } catch (e: Exception) { err = e.msg }
                    busy = false
                }
            }) { Text(if (busy) "جارٍ الحفظ…" else "تأكيد الإرجاع") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إلغاء") } },
    )
}
