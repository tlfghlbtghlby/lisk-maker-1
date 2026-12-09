package com.mufakir.nativeapp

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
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

private fun fmt(v: Double): String = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))
private fun numStr(v: Double): String = if (v % 1.0 == 0.0) v.toLong().toString() else v.toString()

/** تعديل قائمة: كمية/سعر كل سطر (الكمية 0 = حذف السطر) + الخصم + المدفوع (للآجل). */
@Composable
fun InvoiceEditDialog(session: Session, iv: Inv, onDone: () -> Unit, onClose: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val qs = remember { mutableStateMapOf<Int, String>() }
    val ps = remember { mutableStateMapOf<Int, String>() }
    var disc by remember { mutableStateOf(if (iv.discount > 0) numStr(iv.discount) else "") }
    var paid by remember { mutableStateOf(numStr(iv.paid)) }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(iv.id) { iv.items.forEach { qs[it.idx] = numStr(it.qty); ps[it.idx] = numStr(it.unitPrice) } }
    fun d(s: String?) = (s ?: "").replace(",", "").trim().toDoubleOrNull() ?: 0.0
    var sub = 0.0
    iv.items.forEach { sub += Math.max(0.0, d(ps[it.idx]) * d(qs[it.idx]) - it.disc) }
    val total = Math.max(0.0, sub - Math.max(0.0, d(disc)))
    val kb = KeyboardOptions(keyboardType = KeyboardType.Decimal)
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text("تعديل — " + iv.number.takeLast(9), fontSize = 14.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (iv.returned > 0 || iv.status == "partially_returned") Text("تنبيه: في القائمة إرجاع سابق. التعديل يحسب القائمة من الكميات الأصلية (كما في الويب) وتُسجَّل الإرجاعات السابقة كأنها لم تحدث، فراجع المدفوع بعد الحفظ.", fontSize = 11.sp, color = cs.error)
                Text("اجعل الكمية 0 لحذف السطر. المخزن ودين الزبون ومجاميع الشفت تُعدَّل تلقائياً.", fontSize = 11.sp, color = cs.onSurfaceVariant)
                iv.items.forEach { it ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(it.name + if (it.gift) " (هدية)" else "", fontSize = 12.sp, maxLines = 2)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(qs[it.idx] ?: "", { v -> qs[it.idx] = v }, singleLine = true, label = { Text("الكمية") }, keyboardOptions = kb, modifier = Modifier.weight(1f))
                            OutlinedTextField(ps[it.idx] ?: "", { v -> ps[it.idx] = v }, singleLine = true, enabled = !it.gift, label = { Text("السعر") }, keyboardOptions = kb, modifier = Modifier.weight(1f))
                        }
                    }
                }
                OutlinedTextField(disc, { disc = it }, singleLine = true, label = { Text("الخصم الإجمالي") }, keyboardOptions = kb, modifier = Modifier.fillMaxWidth())
                if (iv.credit) OutlinedTextField(paid, { paid = it }, singleLine = true, label = { Text("المدفوع") }, keyboardOptions = kb, modifier = Modifier.fillMaxWidth())
                Text("الإجمالي بعد التعديل: " + fmt(total) + "  (كان " + fmt(iv.total) + ")", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch {
                    try {
                        InvoiceOps.edit(session, iv.id, iv.items.map { EditLine(it.idx, d(qs[it.idx]), d(ps[it.idx])) }, d(disc), d(paid))
                        onDone()
                    } catch (e: Exception) { err = e.msg }
                    busy = false
                }
            }) { Text(if (busy) "جارٍ الحفظ…" else "حفظ التعديل") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إلغاء") } },
    )
}

/** تأكيد حذف قائمة (تنتقل إلى السلة 3 أيام ويمكن استعادتها). */
@Composable
fun InvoiceDeleteDialog(session: Session, iv: Inv, onDone: () -> Unit, onClose: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text("حذف القائمة؟", fontSize = 15.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(iv.number + " · " + iv.customerName + " · " + fmt(iv.total), fontSize = 13.sp)
                Text("ستُعاد المواد إلى المخزن ويُخصم دينها من الزبون، وتبقى في «سلة المحذوفات» 3 أيام للاستعادة.", fontSize = 12.sp, color = cs.onSurfaceVariant)
                if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch { try { InvoiceOps.delete(session, iv.id); onDone() } catch (e: Exception) { err = e.msg }; busy = false }
            }) { Text(if (busy) "جارٍ الحذف…" else "حذف", color = cs.error) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إلغاء") } },
    )
}

/** سلة المحذوفات: قوائم/مواد/زبائن محذوفة خلال آخر 3 أيام. */
@Composable
fun TrashScreen(session: Session, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<List<TrashItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var msg by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableStateOf(0) }
    LaunchedEffect(tick) {
        loading = true
        try { list = InvoiceOps.listTrash(session) } catch (e: Exception) { msg = e.msg }
        loading = false
    }
    fun kind(s: String) = when (s) { "invoices" -> "قائمة"; "products" -> "مادة"; "customers" -> "زبون"; "shifts" -> "شفت"; "reps" -> "مندوب"; else -> s }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("سلة المحذوفات", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        Text("تبقى العناصر 3 أيام ثم تُحذف نهائياً.", fontSize = 12.sp, color = cs.onSurfaceVariant)
        if (msg != null) Text(msg!!, color = cs.primary, fontSize = 12.sp, modifier = Modifier.padding(vertical = 4.dp))
        Spacer(Modifier.height(8.dp))
        if (!loading && list.isEmpty()) Text("السلة فارغة.", color = cs.onSurfaceVariant, modifier = Modifier.padding(16.dp))
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(list, key = { it.id }) { t ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(kind(t.section) + " · " + t.label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface, maxLines = 2)
                        Text(t.deletedAt + (if (t.by.isNotEmpty()) " · " + t.by else ""), fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                    TextButton(onClick = {
                        scope.launch {
                            try { InvoiceOps.restore(session, t.id); msg = "تمت الاستعادة."; onChanged(); tick++ } catch (e: Exception) { msg = e.msg }
                        }
                    }) { Text("استعادة") }
                    TextButton(onClick = {
                        scope.launch { try { InvoiceOps.purge(session, t.id); tick++ } catch (e: Exception) { msg = e.msg } }
                    }) { Text("حذف نهائي", color = cs.error) }
                }
            }
        }
    }
}
