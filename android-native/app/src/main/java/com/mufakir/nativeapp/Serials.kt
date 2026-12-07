package com.mufakir.nativeapp

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow

/** مادة متتبَّعة بالأرقام التسلسلية في السلة: العدد المطلوب والأرقام المتاحة. */
data class SerialNeed(val productId: String, val name: String, val count: Int, val available: List<String>)

fun serialNeedsOf(cart: List<CartLine>): List<SerialNeed> {
    val counts = LinkedHashMap<String, Pair<Prod, Int>>()
    for (l in cart) {
        if (!l.p.trackSerials) continue
        val prev = counts[l.p.id]
        counts[l.p.id] = l.p to ((prev?.second ?: 0) + Math.round(l.qty).toInt())
    }
    return counts.values.map { (p, n) -> SerialNeed(p.id, p.name, n, p.serials) }
}

/** نافذة اختيار/مسح الأرقام التسلسلية قبل إتمام البيع. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SerialDialog(needs: List<SerialNeed>, onConfirm: (Map<String, List<String>>) -> Unit, onClose: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val sel = remember { mutableStateOf<Map<String, List<String>>>(needs.associate { it.productId to emptyList() }) }
    var typed by remember { mutableStateOf(mapOf<String, String>()) }
    var msg by remember { mutableStateOf<String?>(null) }
    fun toggle(n: SerialNeed, sn: String) {
        val cur = sel.value[n.productId] ?: emptyList()
        val next = if (sn in cur) cur - sn else if (cur.size >= n.count) { msg = "اكتمل العدد المطلوب لهذه المادة، ألغِ رقماً أولاً."; return } else cur + sn
        msg = null
        sel.value = sel.value + (n.productId to next)
    }
    val done = needs.all { (sel.value[it.productId]?.size ?: 0) == it.count }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("الأرقام التسلسلية", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                needs.forEach { n ->
                    val chosen = sel.value[n.productId] ?: emptyList()
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(n.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text("${chosen.size} / ${n.count}", fontSize = 13.sp, color = if (chosen.size == n.count) cs.primary else cs.error)
                    }
                    if (n.available.isEmpty()) Text("لا توجد أرقام متاحة لهذه المادة. أضفها من بطاقة المادة.", fontSize = 12.sp, color = cs.error)
                    else {
                        OutlinedTextField(
                            typed[n.productId] ?: "", { v ->
                                val hit = n.available.firstOrNull { it.lowercase() == v.trim().lowercase() }
                                if (hit != null && hit !in chosen && chosen.size < n.count) { toggle(n, hit); typed = typed + (n.productId to "") }
                                else typed = typed + (n.productId to v)
                            }, singleLine = true,
                            placeholder = { Text("اكتب أو امسح الرقم للتصفية") }, modifier = Modifier.fillMaxWidth(),
                        )
                        val t = (typed[n.productId] ?: "").trim().lowercase()
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                            n.available.filter { t.isEmpty() || it.lowercase().contains(t) }.take(60).forEach { sn ->
                                FilterChip(selected = sn in chosen, onClick = { toggle(n, sn) }, label = { Text(sn, fontSize = 11.sp) })
                            }
                        }
                    }
                }
                msg?.let { Text(it, color = cs.error, fontSize = 12.sp) }
            }
        },
        confirmButton = { TextButton(enabled = done, onClick = { onConfirm(sel.value) }) { Text("تأكيد ومتابعة البيع") } },
        dismissButton = { TextButton(onClick = onClose) { Text("رجوع") } },
    )
}
