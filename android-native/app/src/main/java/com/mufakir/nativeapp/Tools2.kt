package com.mufakir.nativeapp

import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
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
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

// ───────────────────────── CSV: تصدير واستيراد ─────────────────────────

object Csv {
    fun esc(v: String): String = if (v.any { it == ',' || it == '"' || it == '\n' || it == '\r' || it == ';' }) "\"" + v.replace("\"", "\"\"") + "\"" else v

    fun build(header: List<String>, rows: List<List<String>>): String {
        val sb = StringBuilder("﻿")
        sb.append(header.joinToString(",") { esc(it) }).append("\r\n")
        for (r in rows) sb.append(r.joinToString(",") { esc(it) }).append("\r\n")
        return sb.toString()
    }

    /** يقرأ CSV بفاصل , أو ; أو تبويب مع علامات اقتباس. */
    fun parse(text0: String): List<List<String>> {
        val text = text0.removePrefix("﻿")
        val first = text.lineSequence().firstOrNull() ?: return emptyList()
        val delim = listOf(',', ';', '\t').maxByOrNull { d -> first.count { it == d } } ?: ','
        val out = ArrayList<List<String>>(); var row = ArrayList<String>(); val cell = StringBuilder(); var q = false; var i = 0
        while (i < text.length) {
            val ch = text[i]
            if (q) {
                if (ch == '"') { if (i + 1 < text.length && text[i + 1] == '"') { cell.append('"'); i++ } else q = false } else cell.append(ch)
            } else when (ch) {
                '"' -> q = true
                delim -> { row.add(cell.toString()); cell.setLength(0) }
                '\n' -> { row.add(cell.toString()); cell.setLength(0); if (row.any { it.isNotBlank() }) out.add(row); row = ArrayList() }
                '\r' -> {}
                else -> cell.append(ch)
            }
            i++
        }
        if (cell.isNotEmpty() || row.isNotEmpty()) { row.add(cell.toString()); if (row.any { it.isNotBlank() }) out.add(row) }
        return out
    }

    fun share(ctx: Context, name: String, text: String) {
        val dir = File(ctx.cacheDir, "share").apply { mkdirs() }
        val f = File(dir, name); f.writeText(text, Charsets.UTF_8)
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/csv").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "مشاركة الملف").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private val ALIASES = mapOf(
        "name" to listOf("name", "الاسم", "اسم المادة", "المادة", "product"),
        "code" to listOf("code", "barcode", "الباركود", "باركود", "الكود", "الرمز"),
        "category" to listOf("category", "الفئة", "القسم", "التصنيف"),
        "unit" to listOf("unit", "الوحدة"),
        "cost" to listOf("cost", "سعر الشراء", "الشراء", "التكلفة", "تكلفة"),
        "price" to listOf("price", "retail", "المفرد", "سعر المفرد", "سعر البيع", "البيع", "السعر"),
        "wholesale" to listOf("wholesale", "الجملة", "سعر الجملة"),
        "stock" to listOf("stock", "qty", "quantity", "المخزون", "الكمية", "العدد"),
        "expiry" to listOf("expiry", "expirydate", "انتهاء الصلاحية", "تاريخ الانتهاء", "الصلاحية"),
    )

    fun mapHeader(h: List<String>): Map<String, Int> {
        val m = HashMap<String, Int>()
        h.forEachIndexed { i, raw ->
            val t = raw.trim().lowercase().removePrefix("﻿")
            for ((k, al) in ALIASES) if (!m.containsKey(k) && al.any { it == t }) m[k] = i
        }
        return m
    }
}

object DataIo {
    private fun digits(t: String): String = t.map { c -> if (c in '٠'..'٩') ('0' + (c - '٠')) else if (c in '۰'..'۹') ('0' + (c - '۰')) else c }.joinToString("")
    /** يوحّد رقم الهاتف: أرقام إنجليزية، حذف الرموز، +964 / 00964 تصير 0 */
    fun cleanPhone(raw: String): String {
        var d = digits(raw).filter { it.isDigit() || it == '+' }
        if (d.startsWith("+")) d = d.substring(1)
        if (d.startsWith("00")) d = d.substring(2)
        if (d.startsWith("964")) d = "0" + d.substring(3) else if (Regex("^7\\d{9}$").matches(d)) d = "0$d"
        return d
    }
    private val CW = mapOf(
        "name" to listOf("الاسم", "اسم", "اسم الزبون", "الزبون", "العميل", "اسم العميل", "name", "customer", "client"),
        "phone" to listOf("الهاتف", "هاتف", "رقم الهاتف", "الموبايل", "موبايل", "الجوال", "جوال", "رقم", "تلفون", "phone", "mobile", "tel"),
        "address" to listOf("العنوان", "عنوان", "المنطقة", "المحافظة", "address", "city"),
        "debt" to listOf("الدين", "دين", "المبلغ", "الرصيد", "الباقي", "المتبقي", "عليه", "debt", "balance"),
        "notes" to listOf("ملاحظات", "ملاحظة", "notes", "note"),
    )
    private fun nt(t: String) = digits(t).trim().lowercase().removePrefix("\uFEFF").replace(Regex("\\s+"), " ")

    /** استيراد زبائن بذكاء من CSV (احفظ ملف Excel كـ CSV): كشف الأعمدة، توحيد الهاتف، تخطّي المكرر. يرجع (جديد، متخطّى). */
    suspend fun importCustomers(s: Session, rows0: List<List<String>>, existing: List<Cust>, withDebt: Boolean): Pair<Int, Int> {
        val rows = rows0.filter { r -> r.any { it.isNotBlank() } }
        if (rows.isEmpty()) throw CloudException("الملف فارغ.")
        var hdr = -1; var map = HashMap<String, Int>(); var best = 0
        rows.take(15).forEachIndexed { ri, r ->
            val m = HashMap<String, Int>(); var sc = 0
            r.forEachIndexed { ci, cell -> val t = nt(cell); if (t.isNotEmpty()) for ((f, ws) in CW) if (!m.containsKey(f) && ws.any { nt(it) == t }) { m[f] = ci; sc++ } }
            if (sc > best) { best = sc; hdr = ri; map = m }
        }
        if (hdr < 0 || !map.containsKey("name")) {
            map = HashMap(); hdr = -1
            val width = rows.take(40).maxOf { it.size }
            for (c in 0 until width) {
                val vals = rows.take(40).mapNotNull { it.getOrNull(c)?.trim()?.takeIf { v -> v.isNotEmpty() } }
                if (vals.isEmpty()) continue
                val phoneLike = vals.count { cleanPhone(it).length >= 10 }.toDouble() / vals.size
                val textLike = vals.count { digits(it).replace(",", "").toDoubleOrNull() == null }.toDouble() / vals.size
                if (phoneLike > 0.6 && !map.containsKey("phone")) map["phone"] = c else if (textLike > 0.7 && !map.containsKey("name")) map["name"] = c
            }
            if (!map.containsKey("name")) throw CloudException("لم أجد عمود الأسماء. اجعل الصف الأول عناوين: الاسم، الهاتف، العنوان، الدين.")
        }
        val data = rows.drop(hdr + 1)
        if (data.size > 5000) throw CloudException("الحد الأقصى 5000 زبون في الاستيراد الواحد.")
        val tx = Tx(s).init(); val iso = isoNow()
        val seenPhone = HashSet<String>(); val seenName = HashSet<String>()
        existing.forEach { c -> cleanPhone(c.phone).takeIf { it.isNotEmpty() }?.let { seenPhone.add(it) }; seenName.add(nt(c.name)) }
        fun cell(r: List<String>, k: String) = map[k]?.let { r.getOrNull(it) }?.trim() ?: ""
        var added = 0; var skipped = 0
        data.forEachIndexed { i, r ->
            val name = cell(r, "name"); val phone = cleanPhone(cell(r, "phone"))
            if (name.isEmpty()) { skipped++; return@forEachIndexed }
            if ((phone.isNotEmpty() && phone in seenPhone) || (phone.isEmpty() && nt(name) in seenName)) { skipped++; return@forEachIndexed }
            if (phone.isNotEmpty()) seenPhone.add(phone); seenName.add(nt(name))
            val debt = if (withDebt) (digits(cell(r, "debt")).replace(",", "").replace("٫", ".").toDoubleOrNull() ?: 0.0).coerceAtLeast(0.0) else 0.0
            val c = JSONObject().put("id", "cust_" + System.currentTimeMillis().toString(36) + (1000..9999).random() + i).put("name", name).put("phone", phone)
                .put("address", cell(r, "address")).put("totalDebt", debt).put("notes", cell(r, "notes")).put("createdAt", iso).put("updatedAt", iso)
            tx.add("customers", c); added++
        }
        if (added == 0) throw CloudException("كل الزبائن في الملف موجودون مسبقاً أو بلا أسماء.")
        tx.commit()
        Audit.log(s, "استيراد زبائن من CSV", "جديد $added · متخطّى $skipped")
        return added to skipped
    }

    /** استيراد مواد من CSV: المادة الموجودة (بالباركود) تُحدَّث، والجديدة تُضاف. لا يُحذف شيء. يرجع (جديدة، محدَّثة، متخطّاة). */
    suspend fun importProducts(s: Session, rows: List<List<String>>, existing: List<Prod>): Triple<Int, Int, Int> {
        if (rows.size < 2) throw CloudException("الملف فارغ.")
        val col = Csv.mapHeader(rows[0])
        if (!col.containsKey("name")) throw CloudException("لم أجد عمود «الاسم» في الصف الأول. سمِّ الأعمدة: الاسم، الباركود، الفئة، الوحدة، الشراء، المفرد، الجملة، المخزون.")
        if (rows.size - 1 > 3000) throw CloudException("الحد الأقصى 3000 مادة في الاستيراد الواحد.")
        val tx = Tx(s).init(); val iso = isoNow()
        val byCode = HashMap<String, String>()
        existing.forEach { p -> if (p.code.isNotEmpty()) byCode[p.code] = p.id; p.extra.forEach { x -> byCode.putIfAbsent(x, p.id) } }
        var added = 0; var updated = 0; var skipped = 0
        val seen = HashSet<String>()
        fun cell(r: List<String>, k: String): String = col[k]?.let { r.getOrNull(it) }?.trim() ?: ""
        fun num(r: List<String>, k: String): Double? = cell(r, k).replace(",", "").replace("٫", ".").toDoubleOrNull()
        for (ri in 1 until rows.size) {
            val r = rows[ri]; val name = cell(r, "name"); val code = cell(r, "code")
            if (name.isEmpty()) { skipped++; continue }
            if (code.isNotEmpty() && !seen.add(code)) { skipped++; continue }
            val id = if (code.isNotEmpty()) byCode[code] else null
            val o = (if (id != null) tx.find("products", id) else null)
            val isNew = o == null
            val p = o ?: JSONObject().put("id", "p_" + System.currentTimeMillis().toString(36) + (1000..9999).random() + ri)
                .put("minStock", 0).put("extraCodes", JSONArray()).put("createdAt", iso)
            p.put("name", name).put("updatedAt", iso)
            if (code.isNotEmpty()) p.put("code", code)
            val cat = cell(r, "category"); if (cat.isNotEmpty()) p.put("category", cat)
            val un = cell(r, "unit"); if (un.isNotEmpty()) p.put("unit", un) else if (isNew) p.put("unit", "قطعة")
            val co = num(r, "cost"); if (co != null) p.put("costPrice", co) else if (isNew) p.put("costPrice", 0)
            val pr = num(r, "price"); val wh = num(r, "wholesale")
            if (pr != null) p.put("retailPrice", pr) else if (isNew) p.put("retailPrice", 0)
            if (wh != null) p.put("wholesalePrice", wh) else if (isNew) p.put("wholesalePrice", pr ?: 0.0)
            val stk = num(r, "stock"); if (stk != null) p.put("stock", Math.max(0.0, stk)) else if (isNew) p.put("stock", 0)
            val ex = cell(r, "expiry"); if (Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(ex)) p.put("expiryDate", ex)
            if (isNew) { tx.add("products", p); added++ } else { tx.touch("products", p); updated++ }
        }
        if (added + updated == 0) throw CloudException("لا توجد صفوف صالحة للاستيراد.")
        tx.commit()
        Audit.log(s, "استيراد مواد من CSV", "جديدة $added · محدَّثة $updated · متخطّاة $skipped")
        return Triple(added, updated, skipped)
    }
}

@Composable
fun DataIoScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var msg by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf<List<List<String>>?>(null) }
    var pendingCust by remember { mutableStateOf<List<List<String>>?>(null) }
    val custPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) scope.launch {
            try {
                val text = withContext(Dispatchers.IO) { ctx.contentResolver.openInputStream(uri)!!.use { it.readBytes().toString(Charsets.UTF_8) } }
                val rows = Csv.parse(text)
                if (rows.isEmpty()) msg = "الملف فارغ أو غير صالح." else { pendingCust = rows; msg = "جاهز: ${rows.size} صف. اضغط «استيراد»." }
            } catch (e: Exception) { msg = "تعذّر قراءة الملف." }
        }
    }
    val perms = LocalPerms.current
    val canCost = perms.can("canViewCostPrice")
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) scope.launch {
            try {
                val text = withContext(Dispatchers.IO) { ctx.contentResolver.openInputStream(uri)!!.use { it.readBytes().toString(Charsets.UTF_8) } }
                val rows = Csv.parse(text)
                if (rows.size < 2) msg = "الملف فارغ أو غير صالح." else { pending = rows; msg = "جاهز: ${rows.size - 1} صف. راجع ثم اضغط «استيراد»." }
            } catch (e: Exception) { msg = "تعذّر قراءة الملف." }
        }
    }
    val cur = sm?.settingsRaw?.optString("currency", "د.ع")?.ifEmpty { "د.ع" } ?: "د.ع"
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        ToolHeader("التصدير والاستيراد", onBack)
        Text("تصدير (ملف CSV يفتح في Excel)", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        Button(modifier = Modifier.fillMaxWidth(), enabled = sm != null && perms.can("canAccessInventory"), onClick = {
            val items = sm?.items ?: return@Button
            val header = listOf("الاسم", "الباركود", "الفئة", "الوحدة") + (if (canCost) listOf("الشراء") else emptyList()) + listOf("المفرد", "الجملة", "المخزون", "الانتهاء")
            val rows = items.map { p -> listOf(p.name, p.code, p.category, p.unit) + (if (canCost) listOf(p.cost.toLong().toString()) else emptyList()) + listOf(p.price.toLong().toString(), p.wholesale.toLong().toString(), p.stock.toString().removeSuffix(".0"), p.expiry) }
            try { Csv.share(ctx, "المواد.csv", Csv.build(header, rows)) } catch (e: Exception) { msg = "تعذّر إنشاء الملف." }
        }) { Text("تصدير المواد (${sm?.items?.size ?: 0})") }
        Button(modifier = Modifier.fillMaxWidth(), enabled = sm != null && perms.can("canViewCustomers"), onClick = {
            val rows = (sm?.customersList ?: return@Button).map { listOf(it.name, it.phone, it.debt.toLong().toString()) }
            try { Csv.share(ctx, "الزبائن.csv", Csv.build(listOf("الاسم", "الهاتف", "الدين ($cur)"), rows)) } catch (e: Exception) { msg = "تعذّر إنشاء الملف." }
        }) { Text("تصدير الزبائن والديون (${sm?.customersList?.size ?: 0})") }
        Button(modifier = Modifier.fillMaxWidth(), enabled = sm != null && perms.can("canViewInvoices"), onClick = {
            val rows = (sm?.invoicesList ?: return@Button).map { listOf(it.number, it.date, it.customerName, if (it.credit) "آجل" else "نقدي", it.total.toLong().toString(), it.paid.toLong().toString(), it.remaining.toLong().toString(), it.status) }
            try { Csv.share(ctx, "القوائم.csv", Csv.build(listOf("الرقم", "التاريخ", "الزبون", "النوع", "الإجمالي", "المدفوع", "المتبقي", "الحالة"), rows)) } catch (e: Exception) { msg = "تعذّر إنشاء الملف." }
        }) { Text("تصدير سجل القوائم (${sm?.invoicesList?.size ?: 0})") }
        Button(modifier = Modifier.fillMaxWidth(), enabled = sm != null && perms.can("canViewReports"), onClick = {
            val s0 = sm ?: return@Button
            val aging = Aging.build(s0.customersList, s0.invoicesList, s0.debtEntries)
            val rows = aging.map { r -> listOf(r.c.name, r.c.phone, r.total.toLong().toString()) + (0..3).map { r.buckets[it].toLong().toString() } + listOf(r.oldest.toString()) }
            try { Csv.share(ctx, "أعمار الديون.csv", Csv.build(listOf("الزبون", "الهاتف", "الدين") + Aging.LABELS + listOf("أقدم (يوم)"), rows)) } catch (e: Exception) { msg = "تعذّر إنشاء الملف." }
        }) { Text("تصدير تقرير أعمار الديون") }
        Spacer(Modifier.height(6.dp))
        if (perms.can("canAddNewProduct")) {
            Text("استيراد مواد من CSV", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            Text("الصف الأول عناوين: الاسم، الباركود، الفئة، الوحدة، الشراء، المفرد، الجملة، المخزون، الانتهاء. المادة الموجودة بنفس الباركود تُحدَّث، والجديدة تُضاف، ولا يُحذف شيء. قد يستغرق الاستيراد الكبير دقائق.", fontSize = 11.sp, color = cs.onSurfaceVariant)
            Button(modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = { picker.launch("*/*") }) { Text("اختيار ملف CSV") }
            if (pending != null) Button(modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = {
                busy = true; msg = "جارٍ الاستيراد… لا تغلق الشاشة."
                scope.launch {
                    try { val (a, u, k) = DataIo.importProducts(session, pending!!, sm?.items ?: emptyList()); msg = "تم: $a جديدة، $u محدَّثة" + (if (k > 0) "، $k متخطّاة" else "") + "."; pending = null; onChanged() } catch (e: Exception) { msg = e.msg }
                    busy = false
                }
            }) { Text("استيراد (${(pending?.size ?: 1) - 1} صف)") }
        }
        if (perms.can("canViewCustomers")) {
            Spacer(Modifier.height(6.dp))
            Text("استيراد زبائن من Excel / CSV", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            Text("احفظ ملف Excel بصيغة CSV ثم اختره. يتعرّف التطبيق على أعمدة الاسم والهاتف والعنوان والدين بنفسه، ويوحّد الأرقام، ويتخطّى الزبون المكرر.", fontSize = 11.sp, color = cs.onSurfaceVariant)
            Button(modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = { custPicker.launch("*/*") }) { Text("اختيار ملف الزبائن") }
            if (pendingCust != null) Button(modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = {
                busy = true; msg = "جارٍ الاستيراد… لا تغلق الشاشة."
                scope.launch {
                    try { val (a, k) = DataIo.importCustomers(session, pendingCust!!, sm?.customersList ?: emptyList(), true); msg = "تم: أُضيف $a زبون" + (if (k > 0) "، وتُخطّي $k (مكرر أو بلا اسم)" else ""); pendingCust = null; onChanged() }
                    catch (e: Exception) { msg = e.msg }
                    busy = false
                }
            }) { Text("استيراد (${pendingCust?.size ?: 0} صف)") }
        }
        if (msg != null) Text(msg!!, color = cs.primary, fontSize = 12.sp)
    }
}

// ───────────────────────── ملصقات الباركود (PDF) ─────────────────────────

object Code128 {
    private val P = ("212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,122231,113222,123122,123221,223211,221132," +
        "221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,212123,212321,232121,111323,131123,131321,112313,132113,132311,211313," +
        "231113,231311,112133,112331,132131,113123,113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111," +
        "314111,221411,431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,241112,134111," +
        "111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,131141,114113,114311,411113,411311,113141," +
        "114131,311141,411131,211412,211214,211232,2331112").split(",")

    /** عروض متتالية (شريط، فراغ، …) بالوحدات؛ Code 128 مجموعة B (محارف ASCII 32..126). */
    fun widths(text: String): List<Int> {
        val t = text.filter { it.code in 32..126 }.ifEmpty { "0" }
        val vals = ArrayList<Int>(); vals.add(104)
        t.forEach { vals.add(it.code - 32) }
        var sum = 104; for (i in 1 until vals.size) sum += vals[i] * i
        vals.add(sum % 103); vals.add(106)
        val out = ArrayList<Int>()
        vals.forEach { v -> P[v].forEach { c -> out.add(c - '0') } }
        return out
    }

    fun draw(c: Canvas, text: String, x: Float, y: Float, w: Float, h: Float, paint: Paint) {
        val ws = widths(text); val total = ws.sum() + 20 // مساحة هادئة 10 وحدات بكل جانب
        val u = w / total; var cx = x + 10 * u; var bar = true
        for (k in ws) { if (bar) c.drawRect(cx, y, cx + k * u, y + h, paint); cx += k * u; bar = !bar }
    }
}

object Labels {
    /** يبني PDF: صفحة لكل ملصق بحجم (عرض×ارتفاع) ملم. يرجع الملف. */
    fun pdf(ctx: Context, items: List<Pair<Prod, Int>>, wMm: Int, hMm: Int, showPrice: Boolean, store: String, cur: String): File {
        val ptW = (wMm / 25.4f * 72f).toInt(); val ptH = (hMm / 25.4f * 72f).toInt()
        val doc = PdfDocument()
        val ink = Paint().apply { color = android.graphics.Color.BLACK; isAntiAlias = true }
        val txt = Paint().apply { color = android.graphics.Color.BLACK; isAntiAlias = true; textAlign = Paint.Align.CENTER }
        var n = 0
        for ((p, copies) in items) repeat(copies) {
            n++
            val page = doc.startPage(PdfDocument.PageInfo.Builder(ptW, ptH, n).create()); val c = page.canvas
            val pad = ptW * 0.05f
            var y = pad * 0.6f
            if (store.isNotBlank()) { txt.textSize = ptH * 0.09f; c.drawText(store.take(30), ptW / 2f, y + txt.textSize, txt); y += txt.textSize * 1.25f }
            txt.textSize = ptH * 0.12f; txt.isFakeBoldText = true
            c.drawText(p.name.take(28), ptW / 2f, y + txt.textSize, txt); y += txt.textSize * 1.3f
            txt.isFakeBoldText = false
            val code = p.code.ifEmpty { p.id.takeLast(10) }
            val priceH = if (showPrice) ptH * 0.17f else 0f
            val textH = ptH * 0.09f
            val barH = Math.max(ptH * 0.2f, ptH - y - priceH - textH * 1.6f - pad * 0.6f)
            Code128.draw(c, code, pad, y, ptW - 2 * pad, barH, ink); y += barH
            txt.textSize = textH; c.drawText(code, ptW / 2f, y + textH * 1.1f, txt); y += textH * 1.4f
            if (showPrice) { txt.textSize = priceH; txt.isFakeBoldText = true; c.drawText(mny(p.price) + " " + cur, ptW / 2f, y + priceH * 0.95f, txt); txt.isFakeBoldText = false }
            doc.finishPage(page)
        }
        val dir = File(ctx.cacheDir, "share").apply { mkdirs() }
        val f = File(dir, "ملصقات_الباركود.pdf"); f.outputStream().use { doc.writeTo(it) }; doc.close()
        return f
    }
}

@Composable
fun LabelsScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    var q by remember { mutableStateOf("") }
    val copies = remember { mutableStateMapOf<String, Int>() }
    var size by remember { mutableStateOf(1) }
    var showPrice by remember { mutableStateOf(true) }
    var msg by remember { mutableStateOf<String?>(null) }
    val sizes = listOf(40 to 25, 50 to 30, 60 to 40)
    val all = sm?.items ?: emptyList()
    val shown = remember(all, q) {
        val t = q.trim().lowercase()
        (if (t.isEmpty()) all else all.filter { it.name.lowercase().contains(t) || it.code.lowercase().contains(t) }).sortedBy { it.name }.take(200)
    }
    val chosen = all.filter { (copies[it.id] ?: 0) > 0 }
    val cur = sm?.settingsRaw?.optString("currency", "د.ع")?.ifEmpty { "د.ع" } ?: "د.ع"
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        ToolHeader("ملصقات الباركود", onBack)
        Row(Modifier.padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            sizes.forEachIndexed { i, (w, h) -> FilterChip(selected = size == i, onClick = { size = i }, label = { Text("$w×$h ملم") }) }
        }
        Row(verticalAlignment = Alignment.CenterVertically) { Switch(checked = showPrice, onCheckedChange = { showPrice = it }); Text("  إظهار السعر", fontSize = 13.sp) }
        OutlinedTextField(q, { q = it }, singleLine = true, placeholder = { Text("ابحث عن مادة") }, leadingIcon = { Icon(Icons.Filled.Search, null) }, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(6.dp))
        LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(shown, key = { it.id }) { p ->
                val n = copies[p.id] ?: 0
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (n > 0) cs.primaryContainer else cs.surface).padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(p.name, fontSize = 13.sp, color = cs.onSurface, maxLines = 2)
                        Text((p.code.ifEmpty { "بلا باركود (يُستعمل معرّف المادة)" }) + " · " + mny(p.price), fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                    TextButton(onClick = { if (n > 0) copies[p.id] = n - 1 }) { Text("−", fontSize = 18.sp) }
                    Text(n.toString(), fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(26.dp))
                    TextButton(onClick = { copies[p.id] = Math.min(200, n + 1) }) { Text("+", fontSize = 18.sp) }
                }
            }
        }
        if (msg != null) Text(msg!!, color = cs.error, fontSize = 12.sp)
        Button(enabled = chosen.isNotEmpty(), modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp), onClick = {
            try {
                val (w, h) = sizes[size]
                val f = Labels.pdf(ctx, chosen.map { it to (copies[it.id] ?: 1) }, w, h, showPrice, sm?.storeTitle?.ifEmpty { null } ?: session.storeName, cur)
                val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
                ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "طباعة / مشاركة الملصقات").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                msg = null
            } catch (e: Exception) { msg = "تعذّر إنشاء الملصقات." }
        }) { Text("إنشاء PDF (${chosen.sumOf { copies[it.id] ?: 0 }} ملصق)") }
    }
}

// ───────────────────────── التسعير بالدولار ─────────────────────────

object UsdRepo {
    /** يحفظ التفعيل وسعر الصرف، ويعيد احتساب أسعار الدينار لكل المواد المسعّرة بالدولار. يرجع عدد المواد. */
    suspend fun apply(s: Session, enabled: Boolean, rate: Double): Int {
        if (enabled && !(rate > 0)) throw CloudException("أدخل سعر صرف صحيحاً.")
        val tx = Tx(s).init(); val st = tx.settings(); val iso = isoNow()
        st.put("enableUsdPricing", enabled); if (rate > 0) st.put("usdRate", rate); tx.settingsChanged()
        var count = 0
        if (enabled && rate > 0) {
            val prods: List<JSONObject> = if (tx.delta) { val a = Cloud.getRows(tx.cfg, "r_products"); (0 until a.length()).mapNotNull { a.optJSONObject(it) } } else {
                val a = Cloud.getDoc(tx.cfg, "stores", "store_${s.uid}")?.optJSONArray("products") ?: JSONArray(); (0 until a.length()).mapNotNull { a.optJSONObject(it) } }
            for (src in prods) {
                if (src.optString("priceCurrency") != "USD") continue
                val u = src.optJSONObject("usdPrices") ?: continue
                val p = tx.find("products", src.optString("id")) ?: continue
                p.put("costPrice", Math.round(u.optDouble("cost", 0.0) * rate)).put("retailPrice", Math.round(u.optDouble("retail", 0.0) * rate))
                    .put("wholesalePrice", Math.round(u.optDouble("wholesale", 0.0) * rate)).put("updatedAt", iso)
                if (u.optDouble("superWholesale", 0.0) > 0) p.put("superWholesalePrice", Math.round(u.optDouble("superWholesale") * rate))
                if (u.optDouble("special", 0.0) > 0) p.put("specialPrice", Math.round(u.optDouble("special") * rate))
                tx.touch("products", p); count++
            }
        }
        tx.commit()
        Audit.log(s, "سعر صرف الدولار", (if (enabled) "$rate" else "إيقاف") + " · $count مادة")
        return count
    }
}

@Composable
fun UsdRateCard(session: Session, sm: StoreSummary?, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val st = sm?.settingsRaw
    var on by remember(st) { mutableStateOf(st?.optBoolean("enableUsdPricing", false) == true) }
    var rate by remember(st) { mutableStateOf((st?.optDouble("usdRate", 0.0) ?: 0.0).let { if (it > 0) it.toString().removeSuffix(".0") else "" }) }
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.surface).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("التسعير بالدولار", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
        Row(verticalAlignment = Alignment.CenterVertically) { Switch(checked = on, onCheckedChange = { on = it }); Text("  تفعيل (سعر الدينار = سعر الدولار × الصرف)", fontSize = 12.sp) }
        OutlinedTextField(rate, { rate = it }, singleLine = true, label = { Text("سعر الصرف: كم دينار = 1 دولار") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
        Button(enabled = !busy && sm != null, onClick = {
            busy = true; msg = null
            scope.launch {
                try { val n = UsdRepo.apply(session, on, rate.replace(",", "").toDoubleOrNull() ?: 0.0); msg = "تم الحفظ" + (if (n > 0) " وأُعيد احتساب أسعار $n مادة." else "."); onChanged() } catch (e: Exception) { msg = e.msg }
                busy = false
            }
        }) { Text(if (busy) "جارٍ الحفظ…" else "حفظ وتطبيق على المواد") }
        if (msg != null) Text(msg!!, color = cs.primary, fontSize = 12.sp)
        Text("تسعّر المادة بالدولار من شاشة تعديل المادة بعد التفعيل.", fontSize = 11.sp, color = cs.onSurfaceVariant)
    }
}
