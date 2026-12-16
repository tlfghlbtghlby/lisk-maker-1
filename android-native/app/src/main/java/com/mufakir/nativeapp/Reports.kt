package com.mufakir.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

private fun rm(v: Double): String = java.text.NumberFormat.getInstance(Locale.US).format(Math.round(v))

private val PERIODS = listOf("today" to "اليوم", "yesterday" to "أمس", "week" to "7 أيام", "month" to "هذا الشهر", "lastmonth" to "الشهر الماضي", "all" to "الكل")

private fun range(p: String, cf: String = "", ct: String = ""): Pair<Long, Long> {
    val c = Calendar.getInstance()
    c.set(Calendar.HOUR_OF_DAY, 0); c.set(Calendar.MINUTE, 0); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0)
    val today = c.timeInMillis
    val day = 86_400_000L
    return when (p) {
        "today" -> today to today + day
        "yesterday" -> today - day to today
        "week" -> today - 6 * day to today + day
        "custom" -> dayStartMs(cf) to dayStartMs(ct) + 60_000L
        "month" -> { c.set(Calendar.DAY_OF_MONTH, 1); c.timeInMillis to today + day }
        "lastmonth" -> { c.set(Calendar.DAY_OF_MONTH, 1); val end = c.timeInMillis; c.add(Calendar.MONTH, -1); c.timeInMillis to end }
        else -> 0L to Long.MAX_VALUE
    }
}

private class Rep(
    val count: Int, val sales: Double, val paid: Double, val credit: Double, val profit: Double, val returned: Double,
    val cashCount: Int, val creditCount: Int, val collected: Double, val expenses: Double, val incomeProfit: Double,
    val top: List<Triple<String, Double, Double>>, val days: List<Pair<String, Double>>,
)

private fun build(sm: StoreSummary, p: String, cf: String = "", ct: String = ""): Rep {
    val (a, b) = range(p, cf, ct)
    val dayFmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    val invs = sm.invoicesList.filter { val t = isoMillis(it.iso); t in a until b }
    val valid = invs.filter { it.status != "returned" }
    val top = HashMap<String, DoubleArray>()
    val names = HashMap<String, String>()
    val days = java.util.TreeMap<String, Double>()
    for (i in valid) {
        val d = dayFmt.format(Date(isoMillis(i.iso)))
        days[d] = (days[d] ?: 0.0) + i.total
        for (it in i.items) {
            val q = Math.max(0.0, it.qty - it.returned)
            if (q <= 0) continue
            val k = it.productId.ifEmpty { it.name }
            val arr = top.getOrPut(k) { DoubleArray(2) }
            arr[0] += q; arr[1] += q * it.unitPrice
            names[k] = it.name
        }
    }
    val dateIn = { s: String -> val t = try { dayFmt.parse(s)?.time ?: -1L } catch (e: Exception) { -1L }; t in a until b }
    val pays = sm.paymentsList.filter { !it.voided }.filter { val t = try { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).parse(it.date)?.time ?: -1L } catch (e: Exception) { -1L }; t in a until b }
    return Rep(
        valid.size, valid.sumOf { it.total }, valid.sumOf { it.paid }, valid.sumOf { it.remaining }, valid.sumOf { it.profit },
        invs.sumOf { it.returned }, valid.count { !it.credit }, valid.count { it.credit }, pays.sumOf { it.amount },
        sm.expenses.filter { dateIn(it.date) }.sumOf { it.amount }, sm.incomes.filter { dateIn(it.date) }.sumOf { it.profit },
        top.entries.sortedByDescending { it.value[1] }.take(10).map { Triple(names[it.key] ?: it.key, it.value[0], it.value[1]) },
        days.entries.map { it.key to it.value }.takeLast(31),
    )
}

@Composable
fun ReportsScreen(sm: StoreSummary?, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    var period by remember { mutableStateOf("today") }
    var cFrom by remember { mutableStateOf("") }
    var cTo by remember { mutableStateOf("") }
    val r = remember(sm, period, cFrom, cTo) { sm?.let { build(it, period, cFrom, cTo) } }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState())) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("الأرباح والتقارير", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            PERIODS.forEach { (k, l) -> FilterChip(selected = period == k, onClick = { period = k }, label = { Text(l) }) }
            CustomRangeChip(cFrom, cTo, period == "custom") { f, t -> cFrom = f; cTo = t; period = "custom" }
        }
        if (r == null) { Text("جارٍ التحميل…", color = cs.onSurfaceVariant); return@Column }
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(cs.primaryContainer).padding(18.dp)) {
            Text("المبيعات", fontSize = 13.sp, color = cs.onPrimaryContainer)
            Text(rm(r.sales) + " د.ع", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = cs.onPrimaryContainer)
            Text("${r.count} قائمة · نقدي ${r.cashCount} · آجل ${r.creditCount}", fontSize = 12.sp, color = cs.onPrimaryContainer)
        }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Tile("الربح", rm(r.profit), cs.secondaryContainer, cs.onSecondaryContainer, Modifier.weight(1f))
            Tile("صافي بعد المصاريف", rm(r.profit - r.expenses + r.incomeProfit), cs.tertiaryContainer, cs.onTertiaryContainer, Modifier.weight(1f))
        }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Tile("الواصل", rm(r.paid), cs.surface, cs.onSurface, Modifier.weight(1f))
            Tile("ديون جديدة", rm(r.credit), cs.surface, cs.error, Modifier.weight(1f))
        }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Tile("ديون مستلمة", rm(r.collected), cs.surface, cs.primary, Modifier.weight(1f))
            Tile("المصاريف", rm(r.expenses), cs.surface, cs.onSurface, Modifier.weight(1f))
        }
        if (r.returned > 0) Text("مرتجعات: " + rm(r.returned) + " د.ع", fontSize = 12.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp))

        if (r.days.size > 1) {
            Spacer(Modifier.height(14.dp))
            Text("المبيعات اليومية", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            val mx = r.days.maxOf { it.second }.coerceAtLeast(1.0)
            Row(Modifier.fillMaxWidth().height(120.dp).padding(top = 8.dp).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.Bottom) {
                r.days.forEach { (d, v) ->
                    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxHeight(), verticalArrangement = Arrangement.Bottom) {
                        Box(Modifier.width(18.dp).height((90 * (v / mx)).coerceAtLeast(2.0).dp).clip(RoundedCornerShape(5.dp)).background(cs.primary))
                        Text(d.takeLast(2), fontSize = 9.sp, color = cs.onSurfaceVariant)
                    }
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        Text("الأكثر مبيعاً", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        Column(Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(18.dp)).background(cs.surface).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (r.top.isEmpty()) Text("لا توجد مبيعات في هذه الفترة", fontSize = 12.sp, color = cs.onSurfaceVariant)
            r.top.forEachIndexed { i, (n, q, v) ->
                Row {
                    Text("${i + 1}. $n", Modifier.weight(1f), fontSize = 13.sp, maxLines = 1, color = cs.onSurface)
                    Text("× " + (if (q % 1.0 == 0.0) q.toLong().toString() else String.format(Locale.US, "%.2f", q)) + "  ·  " + rm(v), fontSize = 12.sp, color = cs.onSurfaceVariant)
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        val debtors = sm!!.customersList.filter { it.debt > 0 }.sortedByDescending { it.debt }.take(5)
        if (debtors.isNotEmpty()) {
            Text("أكبر المدينين", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            Column(Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(18.dp)).background(cs.surface).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                debtors.forEach { Row { Text(it.name, Modifier.weight(1f), fontSize = 13.sp, color = cs.onSurface); Text(rm(it.debt), fontSize = 13.sp, color = cs.error, fontWeight = FontWeight.Bold) } }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun Tile(label: String, value: String, bg: Color, fg: Color, modifier: Modifier) {
    Column(modifier.clip(RoundedCornerShape(18.dp)).background(bg).padding(14.dp)) {
        Text(label, fontSize = 12.sp, color = fg.copy(alpha = 0.8f))
        Text(value, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = fg)
    }
}
