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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

data class RsvItem(val id: String, val name: String, val barcode: String, val price: Double, val qty: Double)
data class Rsv(val id: String, val code: String, val name: String, val phone: String, val address: String, val note: String,
               val meta: JSONObject, val items: List<RsvItem>, val total: Double, val status: String, val created: String)

/** سلة جاهزة تُفتح في نقطة البيع (من حجز). */
data class Preload(val lines: List<CartLine>, val credit: Boolean, val customerId: String, val tag: Long = System.currentTimeMillis())

object RsvRepo {
    private fun cfg(s: Session) = s.cloud ?: CloudCfg.MAIN

    suspend fun list(s: Session): List<Rsv> {
        val t = Cloud.rpc(cfg(s), "list_reservations", JSONObject().put("p_store", s.uid))
        val a = if (t.isBlank() || t == "null") JSONArray() else JSONArray(t)
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { o ->
            val its = o.optJSONArray("items") ?: JSONArray()
            Rsv(o.optString("id"), if (o.isNull("code")) "" else o.optString("code"), o.optString("cust_name"), o.optString("cust_phone"),
                o.optString("cust_address"), o.optString("note"), o.optJSONObject("meta") ?: JSONObject(),
                (0 until its.length()).mapNotNull { its.optJSONObject(it) }.map { RsvItem(it.optString("id"), it.optString("name"), it.optString("barcode"), it.optDouble("price", 0.0), it.optDouble("qty", 0.0)) },
                o.optDouble("total", 0.0), o.optString("status"), o.optString("created_at"))
        }
    }

    suspend fun setStatus(s: Session, id: String, from: List<String>, to: String): Boolean {
        val t = Cloud.rpc(cfg(s), "set_reservation_status", JSONObject().put("p_store", s.uid).put("p_id", id).put("p_from", JSONArray(from)).put("p_to", to))
        return t.trim() == "true"
    }

    suspend fun setMeta(s: Session, id: String, meta: JSONObject) {
        Cloud.rpc(cfg(s), "update_reservation_meta", JSONObject().put("p_store", s.uid).put("p_id", id).put("p_meta", meta))
    }
}

private fun rm2(v: Double) = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))
private fun qn(v: Double) = if (v % 1.0 == 0.0) v.toLong().toString() else v.toString()
private val ST_LABEL = mapOf("new" to "بانتظار الموافقة", "accepted" to "بانتظار التجهيز", "ready" to "تم التجهيز", "invoiced" to "فُوتر", "rejected" to "مرفوض", "cancelled" to "ملغى")

@Composable
fun ReservationsScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onToPos: (Preload) -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<List<Rsv>?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var msg by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableIntStateOf(0) }
    var tab by remember { mutableStateOf("new") }
    var busy by remember { mutableStateOf("") }
    var confirmR by remember { mutableStateOf<Rsv?>(null) }
    var prepR by remember { mutableStateOf<Rsv?>(null) }
    var preview by remember { mutableStateOf<Rsv?>(null) }
    LaunchedEffect(tick) {
        while (true) {
            try { list = RsvRepo.list(session); err = null } catch (e: Exception) { err = e.msg }
            delay(30_000)
        }
    }
    val products = sm?.items ?: emptyList()
    fun cName(r: Rsv) = r.meta.optJSONObject("cust")?.optString("name")?.ifEmpty { null } ?: r.name.ifEmpty { "زبون" }
    fun cPhone(r: Rsv) = r.meta.optJSONObject("cust")?.optString("phone")?.ifEmpty { null } ?: r.phone
    fun confirmText(r: Rsv): String = (listOf("✅ تم تأكيد حجزك — " + (sm?.storeTitle?.ifEmpty { null } ?: session.storeName), "") +
        r.items.mapIndexed { n, i -> "${n + 1}) ${i.name} × ${qn(i.qty)} = ${rm2(i.price * i.qty)}" } + listOf("", "المجموع: " + rm2(r.total)) +
        (r.meta.optString("note2").takeIf { it.isNotEmpty() }?.let { listOf("", "📝 " + it) } ?: emptyList())).joinToString("\n").trim()
    fun toInv(r: Rsv): Inv {
        val c = sm?.customersList?.firstOrNull { it.id == r.meta.optString("customerId") }
        val credit = r.meta.optString("saleType") == "credit"
        return Inv("rsv_" + r.id, "حجز-" + r.id.take(4).uppercase(), localTime(r.created), c?.id ?: "", cName(r), credit, r.total, 0.0, r.total, 0.0,
            emptyList(), "unpaid", r.items.mapIndexed { k, i -> InvItem(k, i.id, i.name, i.qty, 0.0, i.price) }, 0.0,
            c?.debt ?: 0.0, (c?.debt ?: 0.0) + (if (credit) r.total else 0.0), repName = r.meta.optString("repName"))
    }
    fun stock(r: Rsv, sign: Double) = r.items.filter { i -> products.any { it.id == i.id } }.map { it.id to sign * it.qty }
    fun act(r: Rsv, block: suspend () -> Unit) {
        busy = r.id; msg = null
        scope.launch { try { block() } catch (e: Exception) { msg = e.msg }; busy = ""; tick++ }
    }
    suspend fun status(r: Rsv, from: List<String>, to: String): Boolean {
        val ok = RsvRepo.setStatus(session, r.id, from, to)
        if (!ok) msg = "تغيّرت حالة هذا الحجز من جهاز آخر. تم التحديث."
        return ok
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("الحجوزات", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            IconButton(onClick = { tick++ }) { Icon(Icons.Filled.Refresh, "تحديث") }
        }
        if (!session.plusOk || sm?.checkerPlus == false) {
            Text("الحجوزات تعمل مع «قارئ الأسعار المتقدم». يجب أن تفعّله الإدارة لحسابك، ثم تفعّله أنت من إعدادات تطبيق الويب.", fontSize = 13.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(8.dp))
        }
        val l = list ?: emptyList()
        val groups = mapOf("companies" to l.filter { it.meta.optJSONObject("delivery")?.optString("method") == "company" }, "new" to l.filter { it.status == "new" }, "accepted" to l.filter { it.status == "accepted" }, "ready" to l.filter { it.status == "ready" }, "all" to l.sortedByDescending { it.created })
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("new" to "بانتظار الموافقة", "accepted" to "بانتظار التجهيز", "ready" to "تم التجهيز", "all" to "الكل", "companies" to "شركات التوصيل").forEach { (k, t) ->
                FilterChip(selected = tab == k, onClick = { tab = k }, label = { Text("$t (${groups[k]?.size ?: 0})") })
            }
        }
        if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
        if (msg != null) Text(msg!!, color = cs.primary, fontSize = 12.sp)
        if (list == null && err == null) Text("جارٍ التحميل…", color = cs.onSurfaceVariant, modifier = Modifier.padding(16.dp))
        LazyColumn(Modifier.fillMaxSize().padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (tab == "companies") {
                val sent = groups["companies"] ?: emptyList()
                val comps = sm?.companies ?: emptyList()
                if (comps.isEmpty()) item { Text("لا توجد شركات توصيل بعد.", color = cs.onSurfaceVariant, fontSize = 13.sp, modifier = Modifier.padding(16.dp)) }
                comps.forEach { (cid, cn) ->
                    val rs = sent.filter { it.meta.optJSONObject("delivery")?.optString("companyId") == cid }.sortedByDescending { it.meta.optString("readyAt").ifEmpty { it.created } }
                    item(key = "c$cid") {
                        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp)) {
                            Row { Text(cn, Modifier.weight(1f), fontWeight = FontWeight.Bold); Text("${rs.size} حجز · " + rm2(rs.sumOf { it.total }), fontSize = 12.sp) }
                            rs.take(30).forEach { r ->
                                val d = r.meta.optJSONObject("delivery")
                                Text(localTime(r.meta.optString("readyAt").ifEmpty { r.created }).take(10) + " · حجز-" + r.id.take(4).uppercase() + " · " + cName(r) + " · " +
                                    (d?.optString("empName")?.ifEmpty { "—" } ?: "—") + " · " + rm2(r.total), fontSize = 11.sp, color = cs.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
            val shown = if (tab == "companies") emptyList() else groups[tab] ?: emptyList()
            if (list != null && shown.isEmpty() && tab != "companies") item { Text("لا توجد حجوزات هنا", color = cs.onSurfaceVariant, fontSize = 13.sp, modifier = Modifier.padding(16.dp)) }
            items(shown, key = { it.id }) { r ->
                val mt = r.meta
                val bg = when (r.status) { "new" -> cs.tertiaryContainer; "accepted" -> cs.secondaryContainer; "ready" -> cs.primaryContainer; else -> cs.surface }
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(bg).padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row {
                        Column(Modifier.weight(1f)) {
                            Text(cName(r) + (if (cPhone(r).isNotEmpty()) " · " + cPhone(r) else ""), fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text(localTime(r.created) + (if (r.code.isNotEmpty()) " · رمز ${r.code}" else ""), fontSize = 11.sp, color = cs.onSurfaceVariant)
                        }
                        Text(ST_LABEL[r.status] ?: r.status, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    val tags = listOfNotNull(
                        mt.optString("saleType").takeIf { it.isNotEmpty() }?.let { if (it == "credit") "آجل (دين)" else "نقدي" },
                        mt.optString("repName").takeIf { it.isNotEmpty() }?.let { "مندوب: $it" },
                        if (mt.optBoolean("inPos", false)) "في نقطة البيع" else null)
                    if (tags.isNotEmpty()) Text(tags.joinToString(" · "), fontSize = 11.sp, color = cs.primary)
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(cs.surface).padding(8.dp)) {
                        r.items.forEach { i -> Row { Text(i.name + " × " + qn(i.qty), Modifier.weight(1f), fontSize = 12.sp); Text(rm2(i.price * i.qty), fontSize = 12.sp) } }
                    }
                    if (r.note.isNotEmpty()) Text("📝 ملاحظة الزبون: " + r.note, fontSize = 11.sp)
                    if (mt.optString("note2").isNotEmpty()) Text("📌 ملاحظة المتجر: " + mt.optString("note2"), fontSize = 11.sp)
                    if (r.status == "ready") {
                        val d = mt.optJSONObject("delivery")
                        val how = when (d?.optString("method")) {
                            "rep" -> "بواسطة مندوب " + mt.optString("repName")
                            "company" -> "شركة توصيل: " + d.optString("companyName") + (if (d.optString("empName").isNotEmpty()) " — " + d.optString("empName") else "")
                            "other" -> d.optString("custom")
                            else -> "أخذها الزبون بيده"
                        }
                        Text("المجهِّز: " + mt.optString("preparedBy").ifEmpty { "—" } + " · الوصول: " + how, fontSize = 11.sp)
                    }
                    if (r.status == "accepted") Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("نوع البيع:", fontSize = 11.sp)
                        listOf("cash" to "نقدي", "credit" to "آجل").forEach { (k, t) ->
                            FilterChip(selected = mt.optString("saleType") == k, onClick = { act(r) { RsvRepo.setMeta(session, r.id, JSONObject().put("saleType", k)) } }, label = { Text(t, fontSize = 11.sp) })
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(rm2(r.total), Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 15.sp)
                        val dis = busy == r.id
                        if (r.status == "new") {
                            FilledTonalButton(enabled = !dis, onClick = { confirmR = r }) { Text("مراجعة وقبول", fontSize = 12.sp) }
                            TextButton(enabled = !dis, onClick = { act(r) { status(r, listOf("new"), "rejected") } }) { Text("رفض", color = cs.error, fontSize = 12.sp) }
                        }
                        if (r.status == "accepted" || r.status == "ready") {
                            TextButton(onClick = { preview = r }) { Text("معاينة", fontSize = 12.sp) }
                            if (cPhone(r).isNotBlank()) TextButton(onClick = {
                                var d = cPhone(r).filter { it.isDigit() }; if (d.startsWith("00")) d = d.substring(2) else if (d.startsWith("0")) d = "964" + d.substring(1)
                                try { ctx.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("https://wa.me/$d?text=" + android.net.Uri.encode(confirmText(r))))) } catch (e: Exception) { msg = "تعذر فتح واتساب." }
                            }) { Text("واتساب", fontSize = 12.sp) }
                        }
                        if (r.status == "accepted") {
                            TextButton(enabled = !dis, onClick = {
                                act(r) {
                                    if (!mt.optBoolean("inPos", false)) { Ops.adjustStock(session, stock(r, 1.0)); RsvRepo.setMeta(session, r.id, JSONObject().put("inPos", true)) }
                                    val lines = r.items.map { i ->
                                        val p = products.firstOrNull { it.id == i.id } ?: Prod(i.id, i.barcode, emptyList(), i.name, "", i.price, 0.0)
                                        CartLine(p, i.qty, "retail", i.price)
                                    }
                                    onChanged()
                                    onToPos(Preload(lines, mt.optString("saleType") == "credit", mt.optString("customerId")))
                                }
                            }) { Text("إلى البيع", fontSize = 12.sp) }
                            if (mt.optBoolean("inPos", false)) FilledTonalButton(enabled = !dis, onClick = {
                                // الحجز بِيع من نقطة البيع: تتغير الحالة فقط (بلا قائمة جديدة ولا خصم مخزون)
                                act(r) { if (status(r, listOf("accepted"), "ready")) { RsvRepo.setMeta(session, r.id, JSONObject().put("readyAt", isoNow())); onChanged() } }
                            }) { Text("تم التجهيز لنقطة البيع", fontSize = 12.sp) }
                            else FilledTonalButton(enabled = !dis, onClick = { prepR = r }) { Text("تم التجهيز", fontSize = 12.sp) }
                            TextButton(enabled = !dis, onClick = {
                                act(r) { if (status(r, listOf("accepted"), "cancelled") && !mt.optBoolean("inPos", false)) { Ops.adjustStock(session, stock(r, 1.0)); onChanged() } }
                            }) { Text("إلغاء", fontSize = 12.sp) }
                        }
                    }
                }
            }
        }
    }

    preview?.let { r -> ReceiptDialog(toInv(r), sm?.storeTitle?.ifEmpty { null } ?: session.storeName, sm?.settingsRaw?.optString("invoiceFooterNote") ?: "", onClose = { preview = null }) }

    confirmR?.let { r ->
        val custs = sm?.customersList ?: emptyList()
        var name by remember(r.id) { mutableStateOf(cName(r)) }
        var phone by remember(r.id) { mutableStateOf(cPhone(r)) }
        var address by remember(r.id) { mutableStateOf(r.meta.optJSONObject("cust")?.optString("address")?.ifEmpty { null } ?: r.address) }
        var note2 by remember(r.id) { mutableStateOf("") }
        var custId by remember(r.id) { mutableStateOf(r.meta.optString("customerId")) }
        var sendTg by remember(r.id) { mutableStateOf(true) }
        val sim = custs.filter { c -> (phone.length >= 6 && c.phone.filter { it.isDigit() }.endsWith(phone.filter { it.isDigit() }.takeLast(8))) || (name.length >= 3 && c.name.contains(name.trim())) }.take(5)
        val short = r.items.filter { i -> products.firstOrNull { it.id == i.id }?.let { it.stock < i.qty } ?: false }.map { it.name }
        AlertDialog(
            onDismissRequest = { confirmR = null },
            title = { Text("مراجعة الحجز وقبوله", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("اسم الزبون") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(phone, { phone = it }, label = { Text("الهاتف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(address, { address = it }, label = { Text("العنوان") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (sim.isNotEmpty()) {
                        Text("زبائن مسجلون مشابهون — اختر لربط الحجز به:", fontSize = 11.sp, color = cs.onSurfaceVariant)
                        sim.forEach { c -> FilterChip(selected = custId == c.id, onClick = { custId = if (custId == c.id) "" else c.id; if (custId.isNotEmpty()) { name = c.name; if (c.phone.isNotEmpty()) phone = c.phone } }, label = { Text(c.name + (if (c.phone.isNotEmpty()) " · " + c.phone else ""), fontSize = 12.sp) }) }
                    }
                    OutlinedTextField(note2, { note2 = it }, label = { Text("ملاحظة المتجر (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (custId.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(checked = sendTg, onCheckedChange = { sendTg = it }); Text("إرسال تأكيد للزبون عبر تليجرام (إن كان مربوطاً)", fontSize = 12.sp) }
                    if (short.isNotEmpty()) Text("⚠ الكمية المتوفرة أقل من المطلوب في: " + short.joinToString("، "), color = cs.error, fontSize = 12.sp)
                }
            },
            confirmButton = {
                TextButton(enabled = busy.isEmpty(), onClick = {
                    val rr = r; confirmR = null
                    act(rr) {
                        if (!status(rr, listOf("new"), "accepted")) return@act
                        Ops.adjustStock(session, stock(rr, -1.0))
                        val meta = JSONObject().put("cust", JSONObject().put("name", name).put("phone", phone).put("address", address)).put("acceptedAt", isoNow())
                        if (custId.isNotEmpty()) meta.put("customerId", custId)
                        if (note2.isNotBlank()) meta.put("note2", note2.trim())
                        RsvRepo.setMeta(session, rr.id, meta)
                        onChanged()
                        if (sendTg && custId.isNotEmpty()) {
                            val text = (listOf("✅ تم تأكيد حجزك — " + (sm?.storeTitle?.ifEmpty { null } ?: session.storeName), "") +
                                rr.items.mapIndexed { n, i -> "${n + 1}) ${i.name} × ${qn(i.qty)} = ${rm2(i.price * i.qty)}" } +
                                listOf("", "المجموع: " + rm2(rr.total)) + (if (note2.isNotBlank()) listOf("", "📝 " + note2.trim()) else emptyList())).joinToString("\n").trim()
                            try {
                                val st = Tx(session).init().settings()
                                val tg = st.optJSONObject("telegram")
                                if (session.tgOk && st.optBoolean("enableTelegram", true) && tg != null && tg.optString("secret").isNotEmpty()) {
                                    Cloud.postJson(CloudCfg.MAIN.url + "/functions/v1/telegram-bot", CloudCfg.MAIN.key,
                                        JSONObject().put("action", "notify").put("storeUid", session.uid).put("secret", tg.optString("secret")).put("customerId", custId).put("customerText", text))
                                    RsvRepo.setMeta(session, rr.id, JSONObject().put("sentTg", true))
                                    msg = "✓ تم القبول وأُرسل التأكيد عبر تليجرام"
                                }
                            } catch (e: Exception) { }
                        }
                    }
                }) { Text("قبول") }
            },
            dismissButton = { TextButton(onClick = { confirmR = null }) { Text("إلغاء") } },
        )
    }

    prepR?.let { r ->
        val reps = sm?.reps ?: emptyList()
        var companies by remember { mutableStateOf(sm?.companies ?: emptyList()) }
        var by by remember(r.id) { mutableStateOf(session.displayName) }
        var method by remember(r.id) { mutableStateOf("hand") }
        var rep by remember(r.id) { mutableStateOf(reps.firstOrNull { it.first == r.meta.optString("repId") }) }
        var comp by remember(r.id) { mutableStateOf(companies.firstOrNull()) }
        var newComp by remember(r.id) { mutableStateOf("") }
        var emp by remember(r.id) { mutableStateOf("") }
        var empPhone by remember(r.id) { mutableStateOf("") }
        var custom by remember(r.id) { mutableStateOf("") }
        var sale by remember(r.id) { mutableStateOf(r.meta.optString("saleType").ifEmpty { "cash" }) }
        val pastEmps = (list ?: emptyList()).mapNotNull { x -> x.meta.optJSONObject("delivery")?.takeIf { it.optString("method") == "company" && it.optString("empName").isNotEmpty() && (comp == null || it.optString("companyId") == comp!!.first) } }
            .map { it.optString("empName") to it.optString("empPhone") }.distinctBy { it.first }.take(6)
        AlertDialog(
            onDismissRequest = { prepR = null },
            title = { Text("تم التجهيز", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(by, { by = it }, label = { Text("اسم المجهِّز") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { listOf("cash" to "نقدي", "credit" to "آجل").forEach { (k, t) -> FilterChip(selected = sale == k, onClick = { sale = k }, label = { Text(t) }) } }
                    Text("طريقة الوصول", fontSize = 12.sp, color = cs.onSurfaceVariant)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("hand" to "بيد الزبون", "rep" to "مندوب", "company" to "شركة توصيل", "other" to "أخرى").forEach { (k, t) -> FilterChip(selected = method == k, onClick = { method = k }, label = { Text(t, fontSize = 12.sp) }) }
                    }
                    if (method == "rep") {
                        if (reps.isEmpty()) Text("لا يوجد مندوبون مسجلون.", fontSize = 12.sp, color = cs.error)
                        reps.forEach { p -> FilterChip(selected = rep?.first == p.first, onClick = { rep = p }, label = { Text(p.second) }) }
                    }
                    if (method == "company") {
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            companies.forEach { c -> FilterChip(selected = comp?.first == c.first, onClick = { comp = c }, label = { Text(c.second, fontSize = 12.sp) }) }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(newComp, { newComp = it }, label = { Text("شركة جديدة") }, singleLine = true, modifier = Modifier.weight(1f))
                            TextButton(onClick = { val n = newComp.trim(); if (n.isNotEmpty()) scope.launch { try { val c = Ops.addDeliveryCompany(session, n); companies = companies + c; comp = c; newComp = "" } catch (e: Exception) { msg = e.msg } } }) { Text("إضافة") }
                        }
                        OutlinedTextField(emp, { emp = it }, label = { Text("اسم موظف التوصيل") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        if (pastEmps.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            pastEmps.forEach { (n, ph) -> FilterChip(selected = emp == n, onClick = { emp = n; empPhone = ph }, label = { Text(n, fontSize = 11.sp) }) }
                        }
                        OutlinedTextField(empPhone, { empPhone = it }, label = { Text("هاتفه") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    }
                    if (method == "other") OutlinedTextField(custom, { custom = it }, label = { Text("الوصف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val rr = r; prepR = null
                    act(rr) {
                        if (!status(rr, listOf("accepted"), "ready")) return@act
                        val d = JSONObject().put("method", method)
                        if (method == "company" && comp != null) d.put("companyId", comp!!.first).put("companyName", comp!!.second).put("empName", emp.trim()).put("empPhone", empPhone.trim())
                        if (method == "other") d.put("custom", custom.trim())
                        val meta = JSONObject().put("saleType", sale).put("preparedBy", by.trim()).put("delivery", d).put("readyAt", isoNow())
                        if (method == "rep" && rep != null) meta.put("repId", rep!!.first).put("repName", rep!!.second)
                        RsvRepo.setMeta(session, rr.id, meta)
                    }
                }) { Text("حفظ") }
            },
            dismissButton = { TextButton(onClick = { prepR = null }) { Text("إلغاء") } },
        )
    }
}
