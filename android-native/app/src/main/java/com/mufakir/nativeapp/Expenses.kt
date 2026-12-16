package com.mufakir.nativeapp

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val EXP_CATS = listOf("مستلزمات المحل", "راتب موظف", "إيجار", "كهرباء وماء", "نقل وتوصيل", "صيانة", "مصاريف أخرى")
private val INC_CATS = listOf("مال قديم", "دفعة / سلفة مستردة", "إيراد جانبي", "بيع غير مسجَّل", "أخرى")
private fun em(v: Double) = java.text.NumberFormat.getInstance(Locale.US).format(Math.round(v))
internal fun todayStr(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

object ExpenseRepo {
    private fun newId(p: String) = p + "_" + System.currentTimeMillis() + "_" + (1000..99999).random().toString(36)

    /** يُضاف إلى settings.expenses أو settings.incomes كما في تطبيق الويب، ويُربط بالشفت المفتوح إن وُجد. */
    suspend fun add(s: Session, income: Boolean, date: String, category: String, desc: String, amount: Double,
                    shift: ShiftInfo?, inDrawer: Boolean, profitMode: String = "none", profitAmount: Double = 0.0) {
        if (category.isBlank()) throw CloudException("اختر أو اكتب التصنيف.")
        if (!(amount > 0)) throw CloudException("أدخل مبلغاً أكبر من صفر.")
        if (income && profitMode == "partial" && (profitAmount < 0 || profitAmount > amount)) throw CloudException("الربح لا يمكن أن يزيد عن المبلغ.")
        val tx = Tx(s).init()
        val st = tx.settings()
        val key = if (income) "incomes" else "expenses"
        val arr = st.optJSONArray(key) ?: JSONArray().also { st.put(key, it) }
        val o = JSONObject().put("id", newId(if (income) "inc" else "exp")).put("date", date).put("category", category.trim()).put("amount", amount)
            .put("createdAt", isoNow())
        if (desc.isNotBlank()) o.put("description", desc.trim())
        if (income) { o.put("profitMode", profitMode); if (profitMode == "partial") o.put("profitAmount", profitAmount) }
        if (shift != null) { o.put("shiftId", shift.id).put("shiftNumber", shift.number).put(if (income) "toCash" else "fromCash", inDrawer) }
        arr.put(o)
        tx.settingsChanged(); tx.commit()
    }

    suspend fun delete(s: Session, income: Boolean, id: String) {
        val tx = Tx(s).init()
        val st = tx.settings()
        val key = if (income) "incomes" else "expenses"
        val old = st.optJSONArray(key) ?: JSONArray()
        val na = JSONArray()
        for (i in 0 until old.length()) { val o = old.optJSONObject(i); if (o == null || o.optString("id") != id) na.put(old.get(i)) }
        st.put(key, na); tx.settingsChanged(); tx.tombSetting(key, id); tx.commit()
    }
}

@Composable
fun ExpensesScreen(session: Session, sm: StoreSummary?, activeShiftId: String?, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var income by remember { mutableStateOf(false) }
    var period by remember { mutableStateOf("month") }
    var cFrom by remember { mutableStateOf("") }
    var cTo by remember { mutableStateOf("") }
    var adding by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    val today = todayStr()
    val inP = { d: String -> when (period) { "today" -> d == today; "month" -> d.take(7) == today.take(7); "year" -> d.take(4) == today.take(4); "custom" -> d.take(10) >= cFrom.take(10) && d.take(10) <= cTo.take(10); else -> true } }
    val exps = (sm?.expenses ?: emptyList()).filter { inP(it.date) }.sortedByDescending { it.date }
    val incs = (sm?.incomes ?: emptyList()).filter { inP(it.date) }.sortedByDescending { it.date }
    val shift = sm?.shiftsList?.firstOrNull { it.id == activeShiftId && it.active }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("المصاريف والواردات", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            FilledTonalButton(onClick = { adding = true; err = null }, shape = RoundedCornerShape(14.dp)) { Icon(Icons.Filled.Add, null); Spacer(Modifier.size(4.dp)); Text("إضافة") }
        }
        Row(Modifier.padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            FilterChip(selected = !income, onClick = { income = false }, label = { Text("المصاريف") })
            FilterChip(selected = income, onClick = { income = true }, label = { Text("الواردات") })
        }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("today" to "اليوم", "month" to "هذا الشهر", "year" to "هذه السنة", "all" to "الكل").forEach { (k, l) -> FilterChip(selected = period == k, onClick = { period = k }, label = { Text(l) }) }
            CustomRangeChip(cFrom, cTo, period == "custom") { f, t -> cFrom = f; cTo = t; period = "custom" }
        }
        val total = if (income) incs.sumOf { it.amount } else exps.sumOf { it.amount }
        Column(Modifier.fillMaxWidth().padding(vertical = 8.dp).clip(RoundedCornerShape(20.dp)).background(cs.primaryContainer).padding(16.dp)) {
            Text(if (income) "مجموع الواردات" else "مجموع المصاريف", fontSize = 12.sp, color = cs.onPrimaryContainer)
            Text(em(total) + " د.ع", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = cs.onPrimaryContainer)
            if (!income) {
                exps.groupBy { it.category }.map { it.key to it.value.sumOf { e -> e.amount } }.sortedByDescending { it.second }.take(5).forEach {
                    Text(it.first + ": " + em(it.second), fontSize = 12.sp, color = cs.onPrimaryContainer)
                }
            } else Text("منها ربح: " + em(incs.sumOf { it.profit }), fontSize = 12.sp, color = cs.onPrimaryContainer)
        }
        if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!income) items(exps, key = { "e" + it.id + it.date }) { e ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(e.category, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface)
                        Text(e.date + (if (e.desc.isNotEmpty()) " · " + e.desc else "") + (if (e.shiftNo > 0) " · شفت ${e.shiftNo}" else ""), fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                    Text(em(e.amount), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.error)
                    if (e.id.isNotEmpty()) IconButton(onClick = { scope.launch { try { ExpenseRepo.delete(session, false, e.id); onChanged() } catch (x: Exception) { err = x.msg } } }) { Icon(Icons.Filled.Delete, "حذف", tint = cs.onSurfaceVariant) }
                }
            }
            if (income) items(incs, key = { "i" + it.id + it.date }) { e ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(e.category, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface)
                        Text(e.date + (if (e.desc.isNotEmpty()) " · " + e.desc else "") + (if (e.profit > 0) " · ربح " + em(e.profit) else ""), fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                    Text(em(e.amount), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.primary)
                    if (e.id.isNotEmpty()) IconButton(onClick = { scope.launch { try { ExpenseRepo.delete(session, true, e.id); onChanged() } catch (x: Exception) { err = x.msg } } }) { Icon(Icons.Filled.Delete, "حذف", tint = cs.onSurfaceVariant) }
                }
            }
            if ((if (income) incs.isEmpty() else exps.isEmpty())) item { Text("لا يوجد شيء في هذه الفترة", fontSize = 13.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(16.dp)) }
        }
    }

    if (adding) {
        val cats = if (income) INC_CATS else (EXP_CATS + (sm?.expenses ?: emptyList()).map { it.category }).distinct()
        var cat by remember { mutableStateOf(cats.first()) }
        var date by remember { mutableStateOf(today) }
        var desc by remember { mutableStateOf("") }
        var amount by remember { mutableStateOf("") }
        var mode by remember { mutableStateOf("none") }
        var pAmt by remember { mutableStateOf("") }
        var drawer by remember { mutableStateOf(true) }
        var busy by remember { mutableStateOf(false) }
        var e2 by remember { mutableStateOf<String?>(null) }
        val kb = KeyboardOptions(keyboardType = KeyboardType.Decimal)
        AlertDialog(
            onDismissRequest = { if (!busy) adding = false },
            title = { Text(if (income) "وارد جديد" else "مصروف جديد", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        cats.forEach { c -> FilterChip(selected = cat == c, onClick = { cat = c }, label = { Text(c, fontSize = 12.sp) }) }
                    }
                    OutlinedTextField(cat, { cat = it }, label = { Text("التصنيف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(amount, { amount = it }, label = { Text("المبلغ") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(date, { date = it }, label = { Text("التاريخ (yyyy-mm-dd)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(desc, { desc = it }, label = { Text("الوصف (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (income) {
                        Text("هل يدخل الأرباح؟", fontSize = 12.sp, color = cs.onSurfaceVariant)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("none" to "لا", "full" to "كله ربح", "partial" to "جزء منه").forEach { (k, l) -> FilterChip(selected = mode == k, onClick = { mode = k }, label = { Text(l, fontSize = 12.sp) }) }
                        }
                        if (mode == "partial") OutlinedTextField(pAmt, { pAmt = it }, label = { Text("مقدار الربح") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.fillMaxWidth())
                    }
                    if (shift != null) Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = drawer, onCheckedChange = { drawer = it })
                        Text(if (income) "دخل إلى درج الشفت ${shift.number}" else "خرج من درج الشفت ${shift.number}", fontSize = 12.sp)
                    }
                    if (e2 != null) Text(e2!!, color = cs.error, fontSize = 12.sp)
                }
            },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    busy = true; e2 = null
                    scope.launch {
                        try {
                            ExpenseRepo.add(session, income, date.trim(), cat, desc, amount.replace(",", "").toDoubleOrNull() ?: 0.0, shift, drawer, mode, pAmt.replace(",", "").toDoubleOrNull() ?: -1.0)
                            adding = false; onChanged()
                        } catch (x: Exception) { e2 = x.msg }
                        busy = false
                    }
                }) { Text(if (busy) "جارٍ الحفظ…" else "حفظ") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = { adding = false }) { Text("إلغاء") } },
        )
    }
}
