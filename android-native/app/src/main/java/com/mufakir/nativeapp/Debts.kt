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
fun DebtsScreen(session: Session, customers: List<Cust>, invoices: List<Inv>, loading: Boolean, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    var q by remember { mutableStateOf("") }
    var onlyDebt by remember { mutableStateOf(true) }
    var sel by remember { mutableStateOf<Cust?>(null) }
    var adding by remember { mutableStateOf(false) }
    val shown = remember(customers, q, onlyDebt) {
        val t = q.trim().lowercase()
        customers.filter { (!onlyDebt || it.debt > 0) && (t.isEmpty() || it.name.lowercase().contains(t) || it.phone.contains(t)) }
            .sortedByDescending { it.debt }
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
    sel?.let { c -> CustomerDialog(session, c, invoices.filter { it.customerId == c.id }.take(8), onDone = { sel = null; onChanged() }, onClose = { sel = null }) }
    if (adding) AddCustomerDialog(session, onDone = { adding = false; onChanged() }, onClose = { adding = false })
}

@Composable
private fun CustomerDialog(session: Session, c: Cust, invs: List<Inv>, onDone: () -> Unit, onClose: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var amount by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text(c.name, fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (c.phone.isNotEmpty()) Text(c.phone, fontSize = 12.sp, color = cs.onSurfaceVariant)
                Text("الدين الحالي: " + m(c.debt) + " د.ع", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = if (c.debt > 0) cs.error else cs.primary)
                OutlinedTextField(amount, { amount = it }, label = { Text("مبلغ الدفعة") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظة (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
                if (invs.isNotEmpty()) {
                    Text("آخر قوائمه", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
                    invs.forEach { Text(it.date + " · " + m(it.total) + (if (it.remaining > 0) "  (باقي " + m(it.remaining) + ")" else ""), fontSize = 11.sp, color = cs.onSurfaceVariant) }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch {
                    try { StoreRepo.recordPayment(session, c, amount.replace(",", "").toDoubleOrNull() ?: 0.0, notes); onDone() }
                    catch (e: Exception) { err = e.message ?: "تعذر الحفظ." }
                    busy = false
                }
            }) { Text(if (busy) "جارٍ الحفظ…" else "تسجيل الدفعة") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إغلاق") } },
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
                    try { StoreRepo.addCustomer(session, name, phone); onDone() } catch (e: Exception) { err = e.message ?: "تعذر الحفظ." }
                    busy = false
                }
            }) { Text("حفظ") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إلغاء") } },
    )
}

@Composable
fun InvoicesScreen(invoices: List<Inv>, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    var q by remember { mutableStateOf("") }
    var sel by remember { mutableStateOf<Inv?>(null) }
    val shown = remember(invoices, q) {
        val t = q.trim().lowercase()
        if (t.isEmpty()) invoices else invoices.filter { it.number.lowercase().contains(t) || it.customerName.lowercase().contains(t) }
    }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("سجل القوائم", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        OutlinedTextField(q, { q = it }, singleLine = true, placeholder = { Text("رقم القائمة أو اسم الزبون") }, leadingIcon = { Icon(Icons.Filled.Search, null) }, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(8.dp))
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
            confirmButton = { TextButton(onClick = { sel = null }) { Text("إغلاق") } },
        )
    }
}
