package com.mufakir.nativeapp

import org.json.JSONArray
import org.json.JSONObject

/** سطر في شاشة تعديل القائمة: الكمية 0 أو أقل = حذف السطر. */
data class EditLine(val idx: Int, val qty: Double, val unitPrice: Double)

/** عنصر في سلة المحذوفات (للعرض). */
data class TrashItem(val id: String, val section: String, val label: String, val deletedAt: String, val by: String)

/**
 * تعديل/حذف/استعادة القوائم بنفس محاسبة تطبيق الويب (المخزون، دين الزبون، عمولة المندوب، الختم، مجاميع الشفت).
 * كل عملية تقرأ البيانات طازجة ثم تكتب العناصر المتغيّرة فقط.
 */
object InvoiceOps {
    private fun r3(v: Double) = Math.round(v * 1000) / 1000.0
    private fun fm(v: Double) = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

    private suspend fun stockBy(tx: Tx, diffs: Map<String, Double>, iso: String) {
        for ((pid, d) in diffs) {
            if (Math.abs(d) < 1e-9) continue
            val p = tx.find("products", pid) ?: continue
            p.put("stock", Math.max(0.0, r3(p.optDouble("stock", 0.0) + d))).put("updatedAt", iso)
            tx.touch("products", p)
        }
    }

    /** القطع المخصومة فعلاً من المخزن لسطر (بعد الإرجاع). */
    private fun netPieces(it: JSONObject): Double {
        val q = it.optDouble("quantity", 0.0)
        val ret = it.optDouble("returnedQuantity", 0.0)
        val ded = if (it.has("deductedPieces")) it.optDouble("deductedPieces", q) else q
        val factor = if (q > 0) ded / q else 1.0
        return Math.max(0.0, q - ret) * factor
    }

    suspend fun edit(s: Session, invoiceId: String, lines: List<EditLine>, discount: Double, paid: Double): Double {
        val tx = Tx(s).init()
        val old = tx.find("invoices", invoiceId) ?: throw CloudException("القائمة غير موجودة.")
        if (old.optString("status") == "returned") throw CloudException("هذه القائمة مُرجَعة بالكامل ولا يمكن تعديلها.")
        val oldItems = old.optJSONArray("items") ?: JSONArray()
        val byIdx0 = lines.associateBy { it.idx }
        for (i in 0 until oldItems.length()) {
            val it = oldItems.optJSONObject(i) ?: continue
            val nq = byIdx0[i]?.qty ?: 0.0
            if (serialsOf(it).isNotEmpty() && Math.abs(nq - it.optDouble("quantity", 0.0)) > 1e-9)
                throw CloudException("لا يمكن تغيير كمية مادة بأرقام تسلسلية (${it.optString("productName", it.optString("name"))}). احذف القائمة أو استعمل الإرجاع.")
        }
        val byIdx = lines.associateBy { it.idx }
        val keep = (0 until oldItems.length()).filter { (byIdx[it]?.qty ?: 0.0) > 0 }
        if (keep.isEmpty()) throw CloudException("لا يمكن حفظ قائمة بلا مواد. استعمل الحذف أو الإرجاع.")
        val iso = isoNow()
        val st = tx.settings()
        val giftCounted = st.optBoolean("giftCostCounted", true)

        // ---- المواد والمجاميع ----
        var subtotal = 0.0; var totalCost = 0.0
        val newItems = JSONArray(); val newPieces = HashMap<String, Double>(); val oldPieces = HashMap<String, Double>()
        for (i in 0 until oldItems.length()) { val it = oldItems.optJSONObject(i) ?: continue; oldPieces.merge(it.optString("productId"), netPieces(it), Double::plus) }
        for (i in keep) {
            val src = oldItems.optJSONObject(i) ?: continue
            val it = JSONObject(src.toString())
            val l = byIdx[i]!!
            val qty = l.qty
            val q0 = src.optDouble("quantity", 0.0)
            val ded0 = if (src.has("deductedPieces")) src.optDouble("deductedPieces", q0) else q0
            val factor = if (q0 > 0) ded0 / q0 else 1.0
            val unitPrice = if (src.optBoolean("isGift", false)) src.optDouble("unitPrice", 0.0) else Math.max(0.0, l.unitPrice)
            val cost = if (it.optBoolean("isGift", false) && !giftCounted) 0.0 else it.optDouble("costPrice", 0.0)
            val lineNet = Math.max(0.0, unitPrice * qty - it.optDouble("discount", 0.0))
            subtotal += lineNet; totalCost += cost * qty
            it.put("quantity", qty).put("unitPrice", unitPrice).put("returnedQuantity", 0).put("deductedPieces", qty * factor)
                .put("costPrice", cost).put("total", Math.round(lineNet)).put("subtotal", lineNet)
            if (it.optBoolean("isWeighted", false)) it.put("weightGrams", Math.round(qty * 1000))
            newItems.put(it)
            newPieces.merge(it.optString("productId"), qty * factor, Double::plus)
        }
        val disc = Math.max(0.0, discount)
        val total = Math.max(0.0, subtotal - disc)
        val direct = old.optString("type") == "direct"
        val paidAmount = if (direct) total else Math.min(Math.max(0.0, paid), total)
        val remaining = Math.max(0.0, total - paidAmount)
        val status = if (remaining == 0.0) "paid" else if (paidAmount > 0) "partial" else "unpaid"
        val rawProfit = total - totalCost

        // ---- المندوب والعمولة ----
        val repId = old.optString("salesRepId")
        var rep: JSONObject? = null
        if (repId.isNotEmpty()) {
            val arr = st.optJSONArray("salesReps")
            if (arr != null) for (i in 0 until arr.length()) { val r = arr.optJSONObject(i); if (r != null && r.optString("id") == repId) { rep = r; break } }
        }
        var commission = 0.0; var storeNet = rawProfit
        if (rep != null) {
            val type = rep.optString("commissionType").ifEmpty { st.optString("repCommissionDefaultType").ifEmpty { "percentage_profit" } }
            val rate = rep.optDouble("commissionRate", 0.0)
            commission = when (type) {
                "percentage_sales" -> Math.round(total * rate / 100).toDouble()
                "fixed_per_invoice" -> Math.round(Math.max(0.0, rate)).toDouble()
                "fixed_per_piece" -> {
                    var pcs = 0.0
                    for (k in 0 until newItems.length()) { val x = newItems.optJSONObject(k) ?: continue; if (!x.optBoolean("isGift", false)) pcs += x.optDouble("deductedPieces", x.optDouble("quantity", 0.0)) }
                    Math.round(Math.max(0.0, pcs * rate)).toDouble()
                }
                else -> Math.round(Math.max(0.0, rawProfit * rate / 100)).toDouble()
            }
            storeNet = Math.max(0.0, rawProfit - commission)
        }

        // ---- المخزن: ما كان مخصوماً ناقص ما سيُخصم الآن ----
        val diffs = HashMap<String, Double>()
        for ((k, v) in oldPieces) diffs.merge(k, v, Double::plus)
        for ((k, v) in newPieces) diffs.merge(k, -v, Double::plus)
        stockBy(tx, diffs, iso)

        // ---- دين الزبون (نفس الزبون) ----
        val cid = old.optString("customerId")
        val legacy = !old.has("debtApplied") && cid.isNotEmpty()
        val oldApplied = if (old.optBoolean("debtApplied", false) && cid.isNotEmpty() && old.optDouble("remainingAmount", 0.0) > 0) old.optDouble("remainingAmount", 0.0) else 0.0
        val cust = if (cid.isNotEmpty()) tx.find("customers", cid) else null
        var prevDebt = if (legacy) old.optDouble("previousDebt", 0.0) else 0.0
        var newApplied = 0.0
        if (cust != null) {
            if (oldApplied > 0) cust.put("totalDebt", cust.optDouble("totalDebt", 0.0) - oldApplied)
            if (!legacy) prevDebt = cust.optDouble("totalDebt", 0.0)
            if (!legacy && remaining > 0) { newApplied = remaining; cust.put("totalDebt", cust.optDouble("totalDebt", 0.0) + newApplied) }
            if (oldApplied > 0 || newApplied > 0) { cust.put("updatedAt", iso); tx.touch("customers", cust) }
        }

        // ---- الختم ----
        val secret = st.optString("invoiceSecret")
        val seal = if (secret.isNotEmpty()) {
            val h = StoreRepo.sha256Hex(listOf(secret, old.optString("invoiceNumber"), Math.round(total * 100), old.optString("date"), old.optString("customerName"), newItems.length()).joinToString("|")).substring(0, 12).uppercase()
            h.substring(0, 4) + "-" + h.substring(4, 8) + "-" + h.substring(8, 12)
        } else old.optString("seal")

        val oldTotal = old.optDouble("total", 0.0); val oldPaid = old.optDouble("paidAmount", 0.0)
        val oldRem = old.optDouble("remainingAmount", 0.0); val oldCost = old.optDouble("totalCost", 0.0)
        val log = old.optJSONArray("editLog") ?: JSONArray()
        log.put(JSONObject().put("date", iso).put("by", Audit.actor).put("summary", "الإجمالي ${fm(oldTotal)} ← ${fm(total)}"))
        val trimmed = JSONArray(); for (i in Math.max(0, log.length() - 20) until log.length()) trimmed.put(log.get(i))
        old.put("items", newItems).put("seal", seal).put("subtotal", subtotal).put("discount", disc).put("total", total)
            .put("paidAmount", paidAmount).put("remainingAmount", remaining).put("previousDebt", prevDebt)
            .put("currentTotalDebt", prevDebt + (if (cust != null && remaining > 0) remaining else 0.0))
            .put("status", status).put("isPartiallyReturned", false).put("totalCost", totalCost).put("netProfit", rawProfit)
            .put("salesRepCommission", commission).put("storeNetProfit", storeNet)
            .put("updatedAt", iso).put("editedAt", iso).put("editLog", trimmed)
        if (legacy) old.remove("debtApplied") else old.put("debtApplied", newApplied > 0)
        tx.touch("invoices", old)

        // ---- الشفت: بالفرق ----
        val sid = old.optString("shiftId")
        if (sid.isNotEmpty()) tx.find("shifts", sid)?.let { sh ->
            val dT = total - oldTotal; val dC = totalCost - oldCost
            sh.put("totalSales", sh.optDouble("totalSales", 0.0) + dT).put("totalPaid", sh.optDouble("totalPaid", 0.0) + (paidAmount - oldPaid))
                .put("totalRemaining", sh.optDouble("totalRemaining", 0.0) + (remaining - oldRem)).put("totalCost", sh.optDouble("totalCost", 0.0) + dC)
                .put("totalProfit", sh.optDouble("totalProfit", 0.0) + (dT - dC))
            tx.touch("shifts", sh)
        }
        tx.commit()
        Audit.log(s, "تعديل فاتورة", old.optString("invoiceNumber") + " · " + old.optString("customerName", "بلا زبون").ifEmpty { "بلا زبون" } + " · " + fm(oldTotal) + "←" + fm(total))
        val cu = st.optString("currency", "د.ع").ifEmpty { "د.ع" }
        val body = listOf(Tg.head(s, "✏️ <b>تعديل قائمة</b>"), "🧾 القائمة: <code>${Tg.e(old.optString("invoiceNumber"))}</code>",
            "الإجمالي: ${fm(oldTotal)} ← <b>${fm(total)} $cu</b>", "المتبقي: ${fm(oldRem)} ← <b>${fm(remaining)}</b>").joinToString("\n")
        Tg.notify(s, st, "invoiceEdited", body, null, null)
        return total
    }

    /** حذف مادة: للأدمن فقط بغض النظر عن الصلاحيات المفعّلة. تُحفظ في سلة المحذوفات (3 أيام) ويمكن استرجاعها من برنامج الويندوز. */
    suspend fun deleteProduct(s: Session, role: String, productId: String) {
        if (role != Roles.ADMIN) throw CloudException("حذف المادة متاح للأدمن فقط.")
        val tx = Tx(s).init()
        val p = tx.find("products", productId) ?: throw CloudException("المادة غير موجودة.")
        tx.moveToTrash("products", JSONObject(p.toString()), p.optString("name").ifEmpty { "مادة" }, Audit.actor)
        tx.remove("products", productId)
        tx.commit()
        try { Audit.log(s, "حذف مادة", p.optString("name")) } catch (e: Exception) { /* السجل لا يعطّل الحذف */ }
    }

    suspend fun delete(s: Session, invoiceId: String) {
        val tx = Tx(s).init()
        val inv = tx.find("invoices", invoiceId) ?: throw CloudException("القائمة غير موجودة.")
        val iso = isoNow()
        val snapshot = JSONObject(inv.toString())
        tx.moveToTrash("invoices", snapshot, inv.optString("invoiceNumber") + " - " + inv.optString("customerName"), Audit.actor)
        val items = inv.optJSONArray("items") ?: JSONArray()
        val diffs = HashMap<String, Double>()
        for (i in 0 until items.length()) {
            val it = items.optJSONObject(i) ?: continue
            if (inv.optString("status") != "returned") diffs.merge(it.optString("productId"), netPieces(it), Double::plus)
            // الأرقام التسلسلية غير المُرجَعة تعود للمادة
            val sold = serialsOf(it)
            if (sold.isNotEmpty()) {
                val back0 = serialsOf(JSONObject().put("serials", it.optJSONArray("returnedSerials") ?: JSONArray()))
                val p = tx.find("products", it.optString("productId"))
                if (p != null) { val cur = serialsOf(p); p.put("serials", JSONArray(cur + sold.filter { x -> x !in back0 && x !in cur })); tx.touch("products", p) }
            }
        }
        stockBy(tx, diffs, iso)
        val cid = inv.optString("customerId"); val rem = inv.optDouble("remainingAmount", 0.0)
        if (inv.optBoolean("debtApplied", false) && cid.isNotEmpty() && inv.optString("status") != "returned" && rem > 0) {
            tx.find("customers", cid)?.let { c -> c.put("totalDebt", c.optDouble("totalDebt", 0.0) - rem).put("updatedAt", iso); tx.touch("customers", c) }
        }
        if (cid.isNotEmpty() && inv.optString("status") != "returned") { val d = Loyalty.reverseDelta(inv); if (d != 0.0) tx.find("customers", cid)?.let { c -> c.put("loyaltyPoints", Math.max(0.0, Math.round((c.optDouble("loyaltyPoints", 0.0) + d) * 1e6) / 1e6)).put("updatedAt", iso); tx.touch("customers", c) } }
        tx.remove("invoices", invoiceId)
        tx.commit()
        Audit.log(s, "حذف فاتورة", inv.optString("invoiceNumber") + " · " + inv.optString("customerName", "بلا زبون").ifEmpty { "بلا زبون" } + " · " + fm(inv.optDouble("total", 0.0)))
        val st = tx.settings(); val cu = st.optString("currency", "د.ع").ifEmpty { "د.ع" }
        val body = listOf(Tg.head(s, "🗑️ <b>حذف قائمة</b>"), "🧾 القائمة: <code>${Tg.e(inv.optString("invoiceNumber"))}</code>",
            "👤 الزبون: ${Tg.e(inv.optString("customerName"))}", "الإجمالي: <b>${fm(inv.optDouble("total", 0.0))} $cu</b>").joinToString("\n")
        Tg.notify(s, st, "invoiceDeleted", body, null, null)
    }

    suspend fun listTrash(s: Session): List<TrashItem> {
        val a = Tx(s).init().trash()
        val cutoff = System.currentTimeMillis() - 3L * 86400000L
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.filter { isoMillis(it.optString("deletedAt")) >= cutoff }
            .sortedByDescending { it.optString("deletedAt") }
            .map { TrashItem(it.optString("id"), it.optString("section"), it.optString("label"), localTime(it.optString("deletedAt")), it.optString("deletedBy")) }
    }

    /** استعادة عنصر من السلة (قوائم/مواد/زبائن): القائمة تُعيد خصم المخزن ودينها كما في الويب. */
    suspend fun restore(s: Session, entryId: String) {
        val tx = Tx(s).init()
        val trash = tx.trash()
        var entry: JSONObject? = null
        val rest = JSONArray()
        for (i in 0 until trash.length()) { val e = trash.optJSONObject(i); if (e != null && e.optString("id") == entryId) entry = e else if (e != null) rest.put(e) }
        val e = entry ?: throw CloudException("العنصر لم يعد في السلة.")
        val section = e.optString("section"); val eid = e.optString("entityId")
        val iso = isoNow()
        val data = JSONObject((e.optJSONObject("data") ?: throw CloudException("بيانات العنصر مفقودة.")).toString()).put("updatedAt", iso)
        if (section !in listOf("invoices", "products", "customers")) throw CloudException("هذا النوع يُستعاد من تطبيق الويب.")
        if (tx.find(section, eid) != null) throw CloudException("يوجد عنصر بنفس المعرّف حالياً؛ لن تُستبدل النسخة الحالية.")
        if (section == "invoices") {
            val items = data.optJSONArray("items") ?: JSONArray()
            val diffs = HashMap<String, Double>()
            if (data.optString("status") != "returned") for (i in 0 until items.length()) { val it = items.optJSONObject(i) ?: continue; diffs.merge(it.optString("productId"), -netPieces(it), Double::plus) }
            stockBy(tx, diffs, iso)
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                val sold = serialsOf(it)
                if (sold.isNotEmpty()) {
                    val back0 = serialsOf(JSONObject().put("serials", it.optJSONArray("returnedSerials") ?: JSONArray()))
                    val p = tx.find("products", it.optString("productId")) ?: continue
                    val gone = sold.filter { x -> x !in back0 }
                    p.put("serials", JSONArray(serialsOf(p).filter { x -> x !in gone })); tx.touch("products", p)
                }
            }
            val rem = data.optDouble("remainingAmount", 0.0); val cid = data.optString("customerId")
            if (data.optBoolean("debtApplied", false) && cid.isNotEmpty() && data.optString("status") != "returned" && rem > 0)
                tx.find("customers", cid)?.let { c -> c.put("totalDebt", c.optDouble("totalDebt", 0.0) + rem).put("updatedAt", iso); tx.touch("customers", c) }
        }
        tx.add(section, data)
        tx.setTrash(rest)
        tx.tombstones().optJSONObject(section)?.remove(eid); tx.tombsChanged()
        tx.commit()
        Audit.log(s, "استعادة من السلة", e.optString("label"))
    }

    suspend fun purge(s: Session, entryId: String) {
        val tx = Tx(s).init(); val trash = tx.trash(); val rest = JSONArray()
        for (i in 0 until trash.length()) { val e = trash.optJSONObject(i); if (e != null && e.optString("id") != entryId) rest.put(e) }
        tx.setTrash(rest); tx.commit()
    }
}
