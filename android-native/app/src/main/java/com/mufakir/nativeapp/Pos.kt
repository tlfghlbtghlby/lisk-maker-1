package com.mufakir.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.launch

private fun money(v: Double): String = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

private val PRICE_TYPES = listOf("retail" to "مفرد", "wholesale" to "جملة", "superWholesale" to "جملة الجملة", "special" to "خاص")

private fun priceFor(p: Prod, type: String): Double = when (type) {
    "wholesale" -> if (p.wholesale > 0) p.wholesale else p.price
    "superWholesale" -> if (p.superW > 0) p.superW else if (p.wholesale > 0) p.wholesale else p.price
    "special" -> if (p.special > 0) p.special else p.price
    else -> p.price
}

@Composable
fun PosScreen(session: Session, sm: StoreSummary?, all: List<Prod>, customers: List<Cust>, reps: List<Pair<String, String>>, activeShiftId: String?, onOpenShifts: () -> Unit, onSold: () -> Unit, preload: Preload? = null, onPreloadUsed: () -> Unit = {}, onAdded: () -> Unit = {}) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val cart = remember { mutableStateListOf<CartLine>() }
    var serialAsk by remember { mutableStateOf<List<SerialNeed>?>(null) }
    var q by remember { mutableStateOf("") }
    var ptype by remember { mutableStateOf("retail") }
    var credit by remember { mutableStateOf(false) }
    var customer by remember { mutableStateOf<Cust?>(null) }
    var loyUse by remember { mutableStateOf("") }
    var copyDlg by remember { mutableStateOf(false) }
    var pasteDlg by remember { mutableStateOf(false) }
    var repId by remember { mutableStateOf<String?>(null) }
    var lastNo by remember { mutableStateOf<String?>(null) }
    var showReceipt by remember { mutableStateOf<Inv?>(null) }
    var pickCust by remember { mutableStateOf(false) }
    var sellAfterPick by remember { mutableStateOf(false) }
    var discount by remember { mutableStateOf("") }
    var paid by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<String?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var notFound by remember { mutableStateOf<String?>(null) }   // باركود ممسوح غير موجود: نعرض «إضافتها؟»
    var addCode by remember { mutableStateOf<String?>(null) }    // نافذة إضافة المادة مفتوحة بهذا الباركود
    var pendingCode by remember { mutableStateOf<String?>(null) } // بعد الإضافة: تُضاف للقائمة عند وصولها

    // قوائم متعددة: كل قائمة لها رقمها وحالتها، والقوائم الأخرى تُحفظ هنا حتى نعود إليها
    class ListSnap(val lines: List<CartLine>, val credit: Boolean, val customer: Cust?, val repId: String?, val discount: String, val paid: String, val ptype: String)
    val held = remember { mutableStateMapOf<Int, ListSnap>() }
    var activeNo by remember { mutableStateOf(1) }
    fun snap() = ListSnap(cart.toList(), credit, customer, repId, discount, paid, ptype)
    fun loadList(sn: ListSnap?) {
        cart.clear()
        if (sn != null) { cart.addAll(sn.lines); credit = sn.credit; customer = sn.customer; repId = sn.repId; discount = sn.discount; paid = sn.paid; ptype = sn.ptype }
        else { credit = false; customer = null; repId = null; discount = ""; paid = "" }
    }
    fun switchTo(no: Int) {
        if (no == activeNo) return
        val target = held[no]
        held[activeNo] = snap()
        held.remove(no)
        loadList(target); activeNo = no; msg = null; err = null
    }
    fun newList(): Int {
        held[activeNo] = snap()
        var n = 1
        while (n == activeNo || held.containsKey(n)) n++
        loadList(null); activeNo = n
        return n
    }
    // بعد إتمام البيع: إن وُجدت قوائم أخرى نرجع لأصغرها بدل ترك قائمة فارغة
    fun afterSale() {
        if (held.isNotEmpty()) {
            val n = held.keys.min()
            val target = held[n]
            held.remove(n)
            loadList(target); activeNo = n
        }
    }

    androidx.compose.runtime.LaunchedEffect(preload?.tag) {
        val pl = preload ?: return@LaunchedEffect
        // لا نمسح ولا ندمج مع قائمة موجودة: إن كانت الحالية فيها مواد تُنشأ قائمة جديدة برقم تالٍ
        val newNo = if (cart.isNotEmpty()) newList() else null
        cart.clear(); cart.addAll(pl.lines); credit = pl.credit
        customer = customers.firstOrNull { it.id == pl.customerId }
        msg = if (newNo != null) "تم نسخ الحجز إلى قائمة جديدة رقم $newNo — قائمتك السابقة محفوظة كما هي" else "تم نسخ الحجز إلى القائمة — راجعها ثم أتمّ البيع"
        onPreloadUsed()
    }

    fun add(p: Prod) {
        val i = cart.indexOfFirst { it.p.id == p.id }
        if (i >= 0) cart[i] = cart[i].copy(qty = cart[i].qty + 1)
        else cart.add(CartLine(p, 1.0, ptype, priceFor(p, ptype)))
        q = ""; msg = null
    }

    fun setType(t: String) {
        ptype = t
        for (i in cart.indices) cart[i] = cart[i].copy(priceType = t, unitPrice = priceFor(cart[i].p, t))
    }

    fun scan() {
        try {
            GmsBarcodeScanning.getClient(ctx).startScan().addOnSuccessListener { b: Barcode ->
                val v = b.rawValue ?: return@addOnSuccessListener
                val hit = all.firstOrNull { it.code == v || it.extra.contains(v) }
                if (hit != null) add(hit) else { q = ""; notFound = v }
            }.addOnFailureListener { err = "تعذر تشغيل الماسح." }
        } catch (e: Exception) { err = "تعذر تشغيل الماسح." }
    }

    androidx.compose.runtime.LaunchedEffect(all) {
        val pc = pendingCode ?: return@LaunchedEffect
        val hit = all.firstOrNull { it.code == pc || it.extra.contains(pc) }
        if (hit != null) { add(hit); pendingCode = null }
    }
    notFound?.let { code ->
        val canAdd = LocalPerms.current.can("canAddNewProduct")
        AlertDialog(
            onDismissRequest = { notFound = null },
            title = { Text("المادة غير موجودة", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = { Text(if (canAdd) "الباركود $code غير موجود في مخزنك. هل تريد إضافتها؟" else "الباركود $code غير موجود في مخزنك، وليست لديك صلاحية إضافة مواد.") },
            confirmButton = { if (canAdd) TextButton(onClick = { addCode = code; notFound = null }) { Text("إضافة المادة") } else TextButton(onClick = { notFound = null }) { Text("حسناً") } },
            dismissButton = { if (canAdd) TextButton(onClick = { notFound = null }) { Text("إلغاء") } },
        )
    }
    addCode?.let { code ->
        EditDialog(session, null, sm?.settingsRaw?.optBoolean("enableSerialNumbers", false) == true,
            onDone = { pendingCode = code; addCode = null; onAdded() }, onClose = { addCode = null }, initialCode = code)
    }

    val results = remember(q, all) {
        val t = q.trim().lowercase()
        if (t.isEmpty()) emptyList() else all.filter {
            it.name.lowercase().contains(t) || it.code.lowercase().contains(t) || it.extra.any { c -> c.lowercase().contains(t) }
        }.take(8)
    }
    val promoRes = remember(cart.toList(), sm) {
        Promo.apply(cart.map { l -> org.json.JSONObject().put("productId", l.p.id).put("productName", l.p.name).put("unitType", "piece").put("unitPrice", l.unitPrice).put("quantity", l.qty).put("costPrice", l.p.cost).put("total", l.unitPrice * l.qty) },
            sm?.settingsRaw?.optJSONArray("promotions"),
            { id -> all.firstOrNull { it.id == id }?.let { org.json.JSONObject().put("name", it.name).put("code", it.code).put("unit", it.unit).put("costPrice", it.cost) } },
            sm?.settingsRaw ?: org.json.JSONObject())
    }
    val subtotal = promoRes.items.sumOf { Math.max(0.0, it.optDouble("unitPrice", 0.0) * it.optDouble("quantity", 0.0) - it.optDouble("discount", 0.0)) }
    val disc = discount.replace(",", "").toDoubleOrNull() ?: 0.0
    val total = Math.max(0.0, subtotal - disc)
    val loyCfg = sm?.settingsRaw?.let { Loyalty.of(it) }
    val loyOn = loyCfg?.optBoolean("enabled", false) == true
    val loyPv = if (loyCfg != null) Loyalty.pointValue(loyCfg, sm?.settingsRaw?.optDouble("usdRate", 0.0) ?: 0.0) else 0.0
    val paidNum = paid.replace(",", "").toDoubleOrNull() ?: 0.0
    val kb = KeyboardOptions(keyboardType = KeyboardType.Decimal)

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(16.dp))
        Text("نقطة البيع", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        if (session.shiftsOn && activeShiftId == null) {
            Row(Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(14.dp)).background(cs.tertiaryContainer).clickable { onOpenShifts() }.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("لا يوجد شفت مفتوح — القوائم لن تُربط بشفت", Modifier.weight(1f), fontSize = 12.sp, color = cs.onTertiaryContainer)
                Text("فتح شفت", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = cs.onTertiaryContainer)
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 8.dp).horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            (held.keys + activeNo).sorted().forEach { no ->
                val n = if (no == activeNo) cart.size else (held[no]?.lines?.size ?: 0)
                FilterChip(selected = no == activeNo, onClick = { switchTo(no) }, label = { Text("قائمة $no" + if (n > 0) " ($n)" else "", fontSize = 12.sp) })
            }
            FilterChip(selected = false, onClick = { newList() }, label = { Text("+ قائمة جديدة", fontSize = 12.sp) })
            if (sm?.settingsRaw?.optBoolean("listCopyEnabled", true) != false) {
                if (cart.isNotEmpty()) FilterChip(selected = false, onClick = { copyDlg = true }, label = { Text("📋 نسخ", fontSize = 12.sp) })
                FilterChip(selected = false, onClick = { pasteDlg = true }, label = { Text("📥 لصق", fontSize = 12.sp) })
            }
        }
        Spacer(Modifier.height(10.dp))
        OutlinedTextField(
            value = q, onValueChange = { q = it; err = null }, singleLine = true,
            placeholder = { Text("ابحث أو امسح باركود") },
            leadingIcon = { Icon(Icons.Filled.Search, null) },
            trailingIcon = {
                Row {
                    if (q.isNotEmpty()) IconButton(onClick = { q = "" }) { Icon(Icons.Filled.Close, "مسح") }
                    IconButton(onClick = { scan() }) { Icon(Icons.Filled.QrCodeScanner, "مسح باركود") }
                }
            },
            keyboardOptions = KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
            keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSearch = {
                val t = q.trim()
                if (t.isNotEmpty()) {
                    val hit = all.firstOrNull { it.code == t || it.extra.contains(t) } ?: results.singleOrNull()
                    if (hit != null) add(hit)
                }
            }),
            shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth(),
        )
        Row(Modifier.padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            PRICE_TYPES.forEach { (k, label) -> FilterChip(selected = ptype == k, onClick = { setType(k) }, label = { Text(label, fontSize = 12.sp) }) }
        }
        if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
        if (msg != null) Text(msg!!, color = cs.primary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        val lastInv = lastNo?.let { n -> sm?.invoicesList?.firstOrNull { it.number == n } }
        if (lastInv != null) TextButton(onClick = { showReceipt = lastInv }) { Text("🖨 طباعة / مشاركة الوصل") }

        if (results.isNotEmpty()) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface)) {
                results.forEach { p ->
                    Row(Modifier.fillMaxWidth().clickable { add(p) }.padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(p.name, Modifier.weight(1f), fontSize = 13.sp, color = cs.onSurface, maxLines = 1)
                        DiscPrice(priceFor(p, ptype), Promo.simpleDiscounted(p.id, priceFor(p, ptype), sm?.settingsRaw?.optJSONArray("promotions")), 13)
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }

        LazyColumn(Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            // ملاحظة آخر سعر بيع لنفس الزبون: تظهر دائماً (حتى لو لم يتغير السعر) عند تفعيلها من إعدادات البرنامج
            val lastNotes = if (customer != null && sm?.settingsRaw?.optBoolean("showLastCustomerPrice", false) == true) {
                val mine = sm.invoicesList.filter { it.customerId == customer!!.id && it.status != "returned" }.sortedByDescending { it.iso.ifEmpty { it.date } }
                cart.toList().reversed().mapNotNull { l ->
                    mine.firstNotNullOfOrNull { inv -> inv.items.firstOrNull { it.productId == l.p.id && !it.gift }?.let { it to inv } }
                        ?.let { (it, inv) -> Triple(l, it.unitPrice, inv.number) }
                }.take(4)
            } else emptyList()
            items(lastNotes, key = { "ln_" + it.first.p.id }) { (l, last, no) ->
                val same = Math.abs(last - l.unitPrice) < 0.0005
                val nf = java.text.NumberFormat.getInstance(java.util.Locale.US)
                Text("ملاحظة: آخر سعر بيع لـ«" + customer!!.name + "» لمادة «" + l.p.name + "» كان " + nf.format(Math.round(last)) +
                    (if (same) " (نفس السعر الحالي)" else " (السعر الحالي " + nf.format(Math.round(l.unitPrice)) + ")") + " — قائمة #" + no,
                    fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (same) Color(0xFF92400E) else Color(0xFFB91C1C),
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (same) Color(0xFFFEF3C7) else Color(0xFFFEE2E2)).padding(horizontal = 10.dp, vertical = 6.dp))
            }
            if (cart.isEmpty()) item {
                Text("السلة فارغة — أضف مواد بالبحث أو الماسح", fontSize = 13.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(vertical = 24.dp))
            }
            items(cart.toList(), key = { it.p.id }) { l ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(l.p.name, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface, maxLines = 2)
                        Text(money(l.unitPrice) + " × " + (if (l.qty % 1.0 == 0.0) l.qty.toLong().toString() else l.qty.toString()) + " = " + money(l.unitPrice * l.qty),
                            fontSize = 11.sp, color = cs.onSurfaceVariant)
                        if (l.qty > l.p.stock) Text("الكمية أكبر من المخزون (${money(l.p.stock)})", fontSize = 10.sp, color = cs.error)
                    }
                    IconButton(onClick = {
                        val i = cart.indexOfFirst { it.p.id == l.p.id }
                        if (i >= 0) { if (cart[i].qty > 1) cart[i] = cart[i].copy(qty = cart[i].qty - 1) else cart.removeAt(i) }
                    }) { Icon(Icons.Filled.Remove, "إنقاص") }
                    IconButton(onClick = { add(l.p) }) { Icon(Icons.Filled.Add, "زيادة") }
                    IconButton(onClick = { cart.removeAll { it.p.id == l.p.id } }) { Icon(Icons.Filled.Delete, "حذف", tint = cs.error) }
                }
            }
        }

        fun sell(serialMap: Map<String, List<String>>) {
            busy = true; err = null; msg = null
            scope.launch {
                val queue = {
                    PendingSales.add(ctx, session.uid, cart.toList(), credit, if (credit) customer?.id else null, disc, paidNum, activeShiftId, repId)
                    cart.clear(); discount = ""; paid = ""; customer = null; lastNo = null
                    afterSale()
                    msg = "لا يوجد إنترنت: حُفظت القائمة على الجهاز وستُرسل تلقائياً عند عودة الاتصال"
                    onSold()
                }
                try {
                    if (sm?.offline == true) queue() else {
                        val no = StoreRepo.checkout(session, cart.toList(), credit, if (credit || loyOn) customer else null, "", disc, paidNum, activeShiftId, repId, serialMap, loyaltyUse = loyUse.toDoubleOrNull() ?: 0.0)
                        cart.clear(); discount = ""; paid = ""; customer = null; loyUse = ""
                        afterSale()
                        msg = "تم حفظ القائمة $no"; lastNo = no
                        onSold()
                    }
                } catch (e: java.io.IOException) { if (serialMap.isEmpty()) queue() else err = "انقطع الاتصال، أعد المحاولة." }
                catch (e: Exception) { err = e.msg }
                busy = false
            }
        }
        fun startSell() {
            val needs = if (sm?.settingsRaw?.optBoolean("enableSerialNumbers", false) == true) serialNeedsOf(cart.toList()) else emptyList()
            if (credit && customer == null) { sellAfterPick = true; pickCust = true }
            else if (needs.isEmpty()) sell(emptyMap())
            else if (sm?.offline == true) err = "البيع بأرقام تسلسلية يحتاج اتصالاً بالإنترنت."
            else serialAsk = needs
        }
        androidx.compose.runtime.LaunchedEffect(sellAfterPick, customer, pickCust) {
            if (sellAfterPick && !pickCust) { sellAfterPick = false; if (customer != null && !busy) startSell() }
        }
        serialAsk?.let { nd -> SerialDialog(nd, onConfirm = { m -> serialAsk = null; sell(m) }, onClose = { serialAsk = null }) }
        Column(Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(22.dp)).background(cs.surface).padding(14.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = !credit, onClick = { credit = false }, label = { Text("نقدي") })
                FilterChip(selected = credit, onClick = { credit = true }, label = { Text("آجل") })
            }
            if (credit || loyOn) {
                Row(Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(14.dp)).background(cs.secondaryContainer).clickable { pickCust = true }.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(customer?.name ?: "اختر الزبون (اختياري)", Modifier.weight(1f), fontSize = 13.sp, color = cs.onSecondaryContainer)
                    if (customer != null) Text("دينه " + money(customer!!.debt), fontSize = 11.sp, color = cs.onSecondaryContainer)
                }
            }
            if (loyOn && customer != null && customer!!.points > 0 && loyPv > 0) {
                val mx = Math.floor(Math.min(customer!!.points, total / loyPv) * 1e6) / 1e6
                OutlinedTextField(loyUse, { loyUse = it }, label = { Text("نقاط الولاء للصرف (رصيده " + Loyalty.fmt(customer!!.points) + "، الأقصى " + Loyalty.fmt(mx) + ")") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
                val u = Math.min(loyUse.toDoubleOrNull() ?: 0.0, mx)
                if (u > 0) Text("⭐ تُخصم " + money(u * loyPv) + " د.ع من القائمة بنقاط الولاء", fontSize = 11.sp, color = cs.primary)
            }
            if (credit) OutlinedTextField(paid, { paid = it }, label = { Text("المدفوع الآن") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
            if (reps.isNotEmpty()) Row(Modifier.padding(top = 6.dp).horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(selected = repId == null, onClick = { repId = null }, label = { Text("بدون مندوب", fontSize = 11.sp) })
                reps.forEach { (id, n) -> FilterChip(selected = repId == id, onClick = { repId = id }, label = { Text(n, fontSize = 11.sp) }) }
            }
            OutlinedTextField(discount, { discount = it }, label = { Text("خصم على القائمة") }, singleLine = true, keyboardOptions = kb, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
            promoRes.notes.forEach { Text("🎁 " + it, fontSize = 11.sp, color = cs.primary) }
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("الإجمالي", fontSize = 14.sp, color = cs.onSurfaceVariant)
                Text(money(total) + " د.ع", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
            }
            if (credit && total > 0) Text("الباقي دين: " + money(Math.max(0.0, total - Math.min(paidNum, total))) + " د.ع", fontSize = 12.sp, color = cs.onSurfaceVariant)
            Button(
                onClick = { startSell() },
                enabled = !busy && cart.isNotEmpty(),
                shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().padding(top = 4.dp).height(52.dp),
            ) {
                if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.5.dp, color = cs.onPrimary)
                else Text("إتمام البيع", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
        }
        Spacer(Modifier.height(8.dp))
    }

    showReceipt?.let { inv -> ReceiptDialog(inv, sm?.storeTitle?.ifEmpty { null } ?: session.storeName, sm?.settingsRaw?.optString("invoiceFooterNote") ?: "", onClose = { showReceipt = null }) }

    if (copyDlg) CopyListDialog(cart.map { CopyLine(it.p.code, it.p.name, it.qty) }, session.storeName.ifEmpty { "هذا المحل" }, onDone = { msg = it; copyDlg = false }, onClose = { copyDlg = false })
    if (pasteDlg) PasteListDialog(all, onPaste = { ok, missing ->
        ok.forEach { (p, q) -> val i = cart.indexOfFirst { it.p.id == p.id }; if (i >= 0) cart[i] = cart[i].copy(qty = cart[i].qty + q) else cart.add(CartLine(p, q, ptype, priceFor(p, ptype))) }
        msg = if (ok.isEmpty()) "لا توجد مادة مطابقة في هذا المحل (بالباركود أو الاسم)." else "تم اللصق" + (if (missing.isNotEmpty()) " — لم تُطابَق " + missing.size + ": " + missing.take(3).joinToString("، ") else "")
        pasteDlg = false
    }, onClose = { pasteDlg = false })

    if (pickCust) {
        var cq by remember { mutableStateOf("") }
        val list = customers.filter { cq.isBlank() || it.name.contains(cq, true) || it.phone.contains(cq) }.take(40)
        AlertDialog(
            onDismissRequest = { pickCust = false },
            title = { Text(if (sellAfterPick) "اختر الزبون لإتمام القائمة بالدين" else "اختر الزبون", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column {
                    OutlinedTextField(cq, { cq = it }, singleLine = true, placeholder = { Text("بحث بالاسم أو الهاتف") }, modifier = Modifier.fillMaxWidth())
                    Column(Modifier.height(280.dp).verticalScroll(rememberScrollState())) {
                        list.forEach { c ->
                            Row(Modifier.fillMaxWidth().clickable { customer = c; pickCust = false }.padding(vertical = 10.dp)) {
                                Text(c.name, Modifier.weight(1f), fontSize = 14.sp)
                                if (loyOn && c.points > 0) Text("⭐" + Loyalty.fmt(c.points) + "  ", fontSize = 12.sp, color = cs.primary)
                                if (c.debt > 0) Text(money(c.debt), fontSize = 12.sp, color = cs.error)
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { customer = null; pickCust = false }) { Text("بدون زبون") } },
            dismissButton = { TextButton(onClick = { pickCust = false }) { Text("إغلاق") } },
        )
    }
}
