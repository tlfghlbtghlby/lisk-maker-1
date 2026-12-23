package com.mufakir.nativeapp

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray

private data class MvRow(val date: String, val kind: String, val label: String, val qty: Double, val cost: Double?, val prevCost: Double?, val sale: Double?, val prevSale: Double?, val unit: String = "")

private fun mnum(v: Double) = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

/** سجل حركة المادة (مثل ويندوز): مبيعات من القوائم + شراء/تعديل/تغيير سعر من سجل المادة، مع سعر البيع الفعلي بعد الخصم. */
@Composable
fun ProductMovementDialog(p: Prod, invoices: List<Inv>, onClose: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val canCost = LocalPerms.current.can("canViewCostPrice")
    val rows = remember(p.id, p.purchaseLog, invoices) {
        val all = ArrayList<MvRow>()
        invoices.forEach { inv ->
            inv.items.forEach { it ->
                if (it.productId != p.id) return@forEach
                val net = if (inv.status == "returned") 0.0 else Math.max(0.0, it.qty - it.returned)
                if (net <= 0.0) return@forEach
                val eff = if (it.gift) 0.0 else if (it.disc > 0 && it.qty > 0) Math.round((it.unitPrice * it.qty - it.disc) / it.qty).toDouble() else it.unitPrice
                val pcs = if (it.unitType == "carton" && it.cap > 0) net * it.cap else net
                all.add(MvRow(inv.iso.ifEmpty { inv.date }, if (it.gift) "gift" else "sale", (if (it.gift) "هدية" else "بيع") + " - قائمة " + inv.number.takeLast(9), pcs, it.cost.takeIf { c -> c > 0 }, null, eff, null,
                    if (it.unitType == "carton") it.packLabel.ifEmpty { "كرتون" } else ""))
            }
        }
        val log = try { if (p.purchaseLog.isBlank()) JSONArray() else JSONArray(p.purchaseLog) } catch (e: Exception) { JSONArray() }
        for (i in 0 until log.length()) {
            val e = log.optJSONObject(i) ?: continue
            val t = e.optString("type")
            all.add(MvRow(e.optString("date"), t, e.optString("note").ifEmpty { when (t) { "purchase" -> "إضافة مخزون"; "adjust" -> "تنقيص يدوي"; else -> "تغيير سعر" } },
                e.optDouble("qty", 0.0), if (e.has("costPrice")) e.optDouble("costPrice") else null, if (e.has("prevCostPrice")) e.optDouble("prevCostPrice") else null,
                if (e.has("salePrice")) e.optDouble("salePrice") else null, if (e.has("prevSalePrice")) e.optDouble("prevSalePrice") else null))
        }
        all.sortedByDescending { it.date }
    }
    val sold = rows.filter { it.kind == "sale" || it.kind == "gift" }.sumOf { it.qty }
    val bought = rows.filter { it.kind == "purchase" }.sumOf { it.qty }
    AlertDialog(
        onDismissRequest = onClose,
        confirmButton = { TextButton(onClick = onClose) { Text("إغلاق") } },
        title = { Text("حركة: " + p.name, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 2) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("إجمالي المشتريات: " + mnum(bought) + " · إجمالي المبيع: " + mnum(sold) + " · المخزون الآن: " + mnum(p.stock), fontSize = 11.sp, color = cs.onSurfaceVariant)
                if (rows.isEmpty()) Text("لا توجد حركة مسجّلة لهذه المادة", fontSize = 12.sp)
                rows.take(150).forEach { r ->
                    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Row(Modifier.fillMaxWidth()) {
                            Text(r.label, Modifier.weight(1f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 2)
                            Text(when (r.kind) { "purchase" -> "+" + mnum(r.qty); "price" -> "0"; else -> "−" + mnum(r.qty) }, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                                color = if (r.kind == "purchase") cs.primary else cs.onSurface)
                        }
                        Text(localTime(r.date), fontSize = 10.sp, color = cs.onSurfaceVariant)
                        if (canCost && r.cost != null) Text("التكلفة: " + mnum(r.cost) + (if (r.prevCost != null) "  (كانت " + mnum(r.prevCost) + (if (r.cost > r.prevCost) " ▲" else " ▼") + ")" else ""), fontSize = 11.sp)
                        if (r.sale != null) Text("سعر البيع: " + mnum(r.sale) + (if (r.unit.isNotEmpty()) " (" + r.unit + ")" else "") + (if (r.prevSale != null) "  (كان " + mnum(r.prevSale) + (if (r.sale > r.prevSale) " ▲" else " ▼") + ")" else ""), fontSize = 11.sp)
                    }
                    Spacer(Modifier.height(1.dp))
                }
            }
        },
    )
}
