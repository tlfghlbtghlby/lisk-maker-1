package com.mufakir.nativeapp

import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId

internal fun money(v: Double): String = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

@Composable
internal fun ToolHeader(title: String, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    Spacer(Modifier.height(12.dp))
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
        Text(title, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
    }
}

// ───────────────────────── أعمار الديون والتذكير ─────────────────────────

data class AgingRow(val c: Cust, val total: Double, val buckets: DoubleArray, val oldest: Int, val overdue: Double, val overdueDays: Int)

object Aging {
    val LABELS = listOf("0–30 يوم", "31–60 يوم", "61–90 يوم", "أكثر من 90")
    private const val DAY = 86400000L

    private fun ms(s: String): Long {
        val m = isoMillis(s); if (m > 0) return m
        return try { LocalDate.parse(s.take(10)).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli() } catch (e: Exception) { 0L }
    }
    private fun age(s: String, now: Long): Int { val t = ms(s); return if (t <= 0) 0 else Math.max(0L, (now - t) / DAY).toInt() }
    private fun bucket(d: Int) = if (d <= 30) 0 else if (d <= 60) 1 else if (d <= 90) 2 else 3

    /** نفس منهجية الويب: دين الزبون الحالي يُوزَّع على مصادره والأحدث يُنسب إليه الدين (الأقدم مسدَّد أولاً). */
    fun build(customers: List<Cust>, invoices: List<Inv>, entries: List<DebtEntry>, now: Long = System.currentTimeMillis()): List<AgingRow> {
        val today = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(now))
        val out = ArrayList<AgingRow>()
        for (c in customers) {
            if (c.debt <= 0.0001) continue
            class Src(val date: String, val amount: Double, val due: String)
            val srcs = ArrayList<Src>()
            for (i in invoices) if (i.customerId == c.id && i.status != "returned" && i.remaining > 0 && i.debtApplied) srcs.add(Src(i.iso, i.remaining, i.due))
            for (e in entries) if (e.customerId == c.id && e.amount > 0) srcs.add(Src(e.date, e.amount, ""))
            srcs.sortByDescending { ms(it.date) }
            var left = c.debt; val b = DoubleArray(4); var oldest = 0; var overdue = 0.0; var overdueDays = 0
            for (s in srcs) {
                if (left <= 0.0001) break
                val take = Math.min(left, s.amount); left -= take
                val d = age(s.date, now); b[bucket(d)] += take; oldest = Math.max(oldest, d)
                if (s.due.length >= 10 && s.due.take(10) < today) { overdue += take; overdueDays = Math.max(overdueDays, Math.max(1, age(s.due, now))) }
            }
            if (left > 0.0001) { val d = age(c.created, now); b[bucket(d)] += left; oldest = Math.max(oldest, d) }
            out.add(AgingRow(c, c.debt, b, oldest, overdue, overdueDays))
        }
        return out.sortedWith(compareByDescending<AgingRow> { it.oldest }.thenByDescending { it.total })
    }

    fun waPhone(p: String): String {
        var d = p.filter { it.isDigit() }
        if (d.startsWith("00")) d = d.substring(2)
        if (d.startsWith("0")) d = "964" + d.substring(1)
        return d
    }

    fun message(store: String, r: AgingRow, cur: String): String {
        val sb = StringBuilder("السلام عليكم ${r.c.name}،\nنذكّركم بأن عليكم مبلغاً مستحقاً قدره ${money(r.total)} $cur")
        if (store.isNotBlank()) sb.append(" لدى $store")
        if (r.overdue > 0.0001) sb.append("\nمنه ${money(r.overdue)} $cur تجاوز موعد الاستحقاق.")
        sb.append("\nنرجو التفضّل بالتسديد في أقرب وقت. شكراً لتعاملكم.")
        return sb.toString()
    }
}

@Composable
fun AgingScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    var onlyOver by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<String?>(null) }
    val rows = remember(sm) { if (sm == null) emptyList() else Aging.build(sm.customersList, sm.invoicesList, sm.debtEntries) }
    val shown = if (onlyOver) rows.filter { it.overdue > 0.0001 } else rows
    val totals = DoubleArray(4); rows.forEach { r -> for (i in 0..3) totals[i] += r.buckets[i] }
    val cur = sm?.settingsRaw?.optString("currency", "د.ع")?.ifEmpty { "د.ع" } ?: "د.ع"
    val store = sm?.storeTitle?.ifEmpty { null } ?: session.storeName
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        ToolHeader("أعمار الديون", onBack)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            Aging.LABELS.forEachIndexed { i, l ->
                Column(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(cs.surface).padding(8.dp)) {
                    Text(l, fontSize = 10.sp, color = cs.onSurfaceVariant)
                    Text(money(totals[i]), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = if (i >= 2) cs.error else cs.onSurface)
                }
            }
        }
        Row(Modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = !onlyOver, onClick = { onlyOver = false }, label = { Text("الكل (${rows.size})") })
            FilterChip(selected = onlyOver, onClick = { onlyOver = true }, label = { Text("متجاوزون الاستحقاق (${rows.count { it.overdue > 0.0001 }})") })
        }
        if (msg != null) Text(msg!!, color = cs.primary, fontSize = 12.sp)
        if (shown.isEmpty()) Text("لا توجد ديون مطابقة.", color = cs.onSurfaceVariant, modifier = Modifier.padding(16.dp))
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(shown, key = { it.c.id }) { r ->
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(r.c.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface, maxLines = 1)
                            Text("أقدم مبلغ منذ ${r.oldest} يوم" + (if (r.overdue > 0.0001) " · متأخر ${money(r.overdue)} (${r.overdueDays} يوم)" else ""), fontSize = 11.sp, color = if (r.overdue > 0.0001) cs.error else cs.onSurfaceVariant)
                        }
                        Text(money(r.total), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = cs.error)
                    }
                    Text((0..3).filter { r.buckets[it] > 0.0001 }.joinToString("  ·  ") { Aging.LABELS[it] + ": " + money(r.buckets[it]) }, fontSize = 11.sp, color = cs.onSurfaceVariant)
                    Row {
                        TextButton(onClick = {
                            val ph = Aging.waPhone(r.c.phone)
                            if (ph.length < 8) msg = "لا يوجد رقم هاتف صالح للزبون ${r.c.name}."
                            else try {
                                ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$ph?text=" + Uri.encode(Aging.message(store, r, cur)))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                                Audit.log(session, "تذكير بالدين (واتساب)", r.c.name + " · " + r.total.toLong())
                            } catch (e: Exception) { msg = "تعذّر فتح واتساب." }
                        }) { Text("تذكير واتساب") }
                        TextButton(onClick = {
                            val ph = r.c.phone.filter { it.isDigit() || it == '+' }
                            if (ph.length < 6) msg = "لا يوجد رقم هاتف للزبون ${r.c.name}."
                            else try {
                                ctx.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$ph")).putExtra("sms_body", Aging.message(store, r, cur)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                                Audit.log(session, "تذكير بالدين (رسالة)", r.c.name + " · " + r.total.toLong())
                            } catch (e: Exception) { msg = "تعذّر فتح الرسائل." }
                        }) { Text("رسالة نصية") }
                    }
                }
            }
        }
    }
}

// ───────────────────────── تنبيهات الصلاحية ─────────────────────────

fun daysLeft(expiry: String): Int? = try {
    java.time.temporal.ChronoUnit.DAYS.between(LocalDate.now(), LocalDate.parse(expiry.take(10))).toInt()
} catch (e: Exception) { null }

@Composable
fun ExpiryScreen(sm: StoreSummary?, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    var mode by remember { mutableStateOf(1) } // 0 الكل، 1 قريبة+منتهية، 2 منتهية
    val warn = AppFlags.expiryWarnDays
    val all = remember(sm) { (sm?.items ?: emptyList()).filter { it.expiry.isNotEmpty() && it.stock > 0 }.mapNotNull { p -> daysLeft(p.expiry)?.let { p to it } }.sortedBy { it.second } }
    val shown = when (mode) { 2 -> all.filter { it.second < 0 }; 1 -> all.filter { it.second <= warn }; else -> all }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        ToolHeader("تنبيهات الصلاحية", onBack)
        if (!AppFlags.expiryOn && all.isEmpty()) Text("ميزة تواريخ الصلاحية غير مفعّلة. فعّلها من إعدادات تطبيق الويب ثم أدخل تاريخ الانتهاء عند تعديل المادة.", fontSize = 12.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(vertical = 8.dp))
        Row(Modifier.padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = mode == 1, onClick = { mode = 1 }, label = { Text("قريبة (≤$warn يوم) ${all.count { it.second <= warn }}") })
            FilterChip(selected = mode == 2, onClick = { mode = 2 }, label = { Text("منتهية ${all.count { it.second < 0 }}") })
            FilterChip(selected = mode == 0, onClick = { mode = 0 }, label = { Text("الكل ${all.size}") })
        }
        if (shown.isEmpty()) Text("لا توجد مواد مطابقة.", color = cs.onSurfaceVariant, modifier = Modifier.padding(16.dp))
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(shown, key = { it.first.id }) { (p, d) ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(p.name, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface, maxLines = 2)
                        Text("ينتهي " + p.expiry + " · المخزون " + money(p.stock), fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                    Text(if (d < 0) "منتهية منذ ${-d} يوم" else if (d == 0) "تنتهي اليوم" else "باقي $d يوم", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (d < 0) cs.error else if (d <= warn) cs.tertiary else cs.onSurface)
                }
            }
        }
    }
}

// ───────────────────────── الجرد وتسوية المخزون ─────────────────────────

object Stocktake {
    /** يضبط مخزون المواد المعدودة إلى الرقم المعدود (قيمة مطلقة) ويسجّل العملية. يرجع عدد المواد المعدَّلة. */
    suspend fun apply(s: Session, counts: Map<String, Double>): Int {
        val tx = Tx(s).init(); val iso = isoNow(); var n = 0; var net = 0.0
        val names = ArrayList<String>()
        for ((id, c) in counts) {
            val p = tx.find("products", id) ?: continue
            val cur = p.optDouble("stock", 0.0)
            if (Math.abs(cur - c) < 1e-9) continue
            p.put("stock", Math.max(0.0, c)).put("updatedAt", iso); tx.touch("products", p)
            n++; net += c - cur; if (names.size < 3) names.add(p.optString("name") + " " + money(cur) + "←" + money(c))
        }
        if (n == 0) return 0
        tx.commit()
        Audit.log(s, "جرد مخزون", "$n مادة · صافي الفرق ${money(net)}" + if (names.isNotEmpty()) " · " + names.joinToString(" | ") else "")
        return n
    }
}

@Composable
fun StocktakeScreen(session: Session, items: List<Prod>, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var q by remember { mutableStateOf("") }
    val counts = remember { mutableStateMapOf<String, String>() }
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<String?>(null) }
    val shown = remember(items, q) {
        val t = q.trim().lowercase()
        (if (t.isEmpty()) items else items.filter { it.name.lowercase().contains(t) || it.code.lowercase().contains(t) || it.extra.any { x -> x.lowercase().contains(t) } }).sortedBy { it.name }.take(300)
    }
    fun parsed(): Map<String, Double> = counts.mapNotNull { (k, v) -> v.replace(",", "").trim().toDoubleOrNull()?.let { d -> if (d >= 0) k to d else null } }.toMap()
    val changes = parsed().filter { (k, v) -> items.firstOrNull { it.id == k }?.let { Math.abs(it.stock - v) > 1e-9 } == true }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        ToolHeader("جرد المخزون", onBack)
        Text("اكتب الكمية المعدودة فعلياً لكل مادة. تُضبط الكمية في النظام عند التطبيق، ويُسجَّل ذلك في سجل التدقيق.", fontSize = 11.sp, color = cs.onSurfaceVariant)
        OutlinedTextField(q, { q = it }, singleLine = true, placeholder = { Text("اسم المادة أو الباركود") }, leadingIcon = { Icon(Icons.Filled.Search, null) },
            trailingIcon = { IconButton(onClick = { try { GmsBarcodeScanning.getClient(ctx).startScan().addOnSuccessListener { b -> q = b.rawValue ?: q } } catch (e: Exception) { msg = "تعذّر تشغيل الماسح." } }) { Icon(Icons.Filled.QrCodeScanner, "مسح") } },
            shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
        if (msg != null) Text(msg!!, color = cs.primary, fontSize = 12.sp, modifier = Modifier.padding(vertical = 4.dp))
        Spacer(Modifier.height(6.dp))
        LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(shown, key = { it.id }) { p ->
                val v = counts[p.id] ?: ""
                val d = v.replace(",", "").trim().toDoubleOrNull()
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(cs.surface).padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(p.name, fontSize = 13.sp, color = cs.onSurface, maxLines = 2)
                        Text("بالنظام: " + money(p.stock) + (if (d != null && Math.abs(d - p.stock) > 1e-9) "  ·  الفرق: " + (if (d - p.stock > 0) "+" else "") + money(d - p.stock) else ""), fontSize = 11.sp,
                            color = if (d != null && Math.abs(d - p.stock) > 1e-9) cs.error else cs.onSurfaceVariant)
                    }
                    OutlinedTextField(v, { x -> counts[p.id] = x }, singleLine = true, placeholder = { Text("المعدود") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.width(100.dp))
                }
            }
        }
        Button(enabled = !busy && changes.isNotEmpty(), modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp), onClick = {
            busy = true; msg = null
            scope.launch {
                try { val n = Stocktake.apply(session, changes); counts.clear(); msg = "تم تعديل $n مادة."; onChanged() } catch (e: Exception) { msg = e.msg }
                busy = false
            }
        }) { Text(if (busy) "جارٍ التطبيق…" else "تطبيق الجرد (${changes.size} مادة)") }
    }
}
