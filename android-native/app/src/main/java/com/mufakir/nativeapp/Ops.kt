package com.mufakir.nativeapp

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

internal fun isoNow(): String =
    SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())

/** يحوّل تاريخ ISO (UTC) إلى ميلي ثانية؛ 0 إن تعذّر. */
internal fun isoMillis(iso: String): Long = try { java.time.Instant.parse(iso).toEpochMilli() } catch (e: Exception) {
    try { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() } catch (e2: Exception) { 0L }
}

/** تاريخ ISO بالتوقيت المحلي للهاتف: yyyy-MM-dd HH:mm */
internal fun localTime(iso: String): String {
    val ms = isoMillis(iso)
    return if (ms > 0) SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date(ms)) else iso.take(16).replace('T', ' ')
}

private fun r3(v: Double) = Math.round(v * 1000) / 1000.0
private fun fm(v: Double) = java.text.NumberFormat.getInstance(Locale.US).format(Math.round(v))
private fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

/** وحدة عمل: تقرأ ما تحتاجه طازجاً ثم تكتب العناصر المتغيّرة فقط (وثيقة كاملة في السحابة العادية، صفوف r_* في نظام التغييرات). */
class Tx(val s: Session) {
    val cfg = s.cloud ?: CloudCfg.MAIN
    val delta = cfg.delta
    private val docId = "store_${s.uid}"
    private var doc = JSONObject()
    private val cache = HashMap<String, JSONObject?>()
    private val dirty = LinkedHashMap<String, Pair<String, JSONObject>>()
    private var settingsObj: JSONObject? = null
    private var settingsDirty = false

    suspend fun init(): Tx {
        if (delta && !Cloud.hasAny(cfg, "r_products") && !Cloud.hasAny(cfg, "r_meta"))
            throw CloudException("هذا المتجر لم يُرحَّل بعد لنظام التغييرات. افتح تطبيق الويب مرة واحدة ثم أعد المحاولة.")
        if (!delta) doc = Cloud.getDoc(cfg, "stores", docId) ?: JSONObject()
        return this
    }

    private fun arr(coll: String): JSONArray = doc.optJSONArray(coll) ?: JSONArray().also { doc.put(coll, it) }

    suspend fun find(coll: String, id: String): JSONObject? {
        if (id.isEmpty()) return null
        if (delta) {
            val k = "$coll|$id"
            if (!cache.containsKey(k)) cache[k] = Cloud.getDoc(cfg, "r_$coll", id)
            return cache[k]
        }
        val a = arr(coll)
        for (i in 0 until a.length()) { val o = a.optJSONObject(i); if (o != null && o.optString("id") == id) return o }
        return null
    }

    fun touch(coll: String, o: JSONObject) { if (delta) dirty["$coll|${o.optString("id")}"] = coll to o }

    fun add(coll: String, o: JSONObject) {
        if (delta) dirty["$coll|${o.optString("id")}"] = coll to o
        else {
            val old = arr(coll); val na = JSONArray(); na.put(o)
            for (i in 0 until old.length()) na.put(old.get(i))
            doc.put(coll, na)
        }
    }

    suspend fun settings(): JSONObject {
        settingsObj?.let { return it }
        val o = if (delta) Cloud.getDoc(cfg, "r_meta", "settings")?.optJSONObject("v") ?: throw IllegalStateException("تعذّر قراءة إعدادات المحل. تأكد من الاتصال وحاول مرة أخرى.")
        else doc.optJSONObject("settings") ?: JSONObject().also { doc.put("settings", it) }
        settingsObj = o
        return o
    }

    /** إضافة عنصر في آخر المصفوفة (للاستعادة بالدمج في الوثيقة الكاملة). */
    fun addRaw(coll: String, o: JSONObject) { arr(coll).put(o) }

    fun settingsChanged() { settingsDirty = true }

    /** حذف عنصر: علامة «محذوف» في نظام التغييرات، أو إزالة من المصفوفة في الوثيقة الكاملة. */
    fun remove(coll: String, id: String) {
        if (delta) dirty["$coll|$id"] = coll to JSONObject().put("id", id).put("_deleted", true).put("updatedAt", isoNow())
        else {
            val old = arr(coll); val na = JSONArray()
            for (i in 0 until old.length()) { val o = old.optJSONObject(i); if (o == null || o.optString("id") != id) na.put(old.get(i)) }
            doc.put(coll, na)
        }
    }

    // ---- سلة المحذوفات وشواهد الحذف (نفس صيغة تطبيق الويب: r_meta trash/tombstones أو وثيقة المتجر) ----
    private var trashArr: JSONArray? = null
    private var tombObj: JSONObject? = null
    private var trashDirty = false
    private var tombDirty = false

    suspend fun trash(): JSONArray {
        trashArr?.let { return it }
        val a = if (delta) Cloud.getDoc(cfg, "r_meta", "trash")?.optJSONArray("v") ?: JSONArray()
        else doc.optJSONArray("trash") ?: JSONArray()
        trashArr = a; return a
    }

    suspend fun tombstones(): JSONObject {
        tombObj?.let { return it }
        val o = if (delta) Cloud.getDoc(cfg, "r_meta", "tombstones")?.optJSONObject("v") ?: JSONObject()
        else doc.optJSONObject("tombstones") ?: JSONObject()
        tombObj = o; return o
    }

    fun setTrash(a: JSONArray) { trashArr = a; trashDirty = true }
    fun tombsChanged() { tombDirty = true }

    /** يسجّل حذف عنصر من قائمة داخل الإعدادات حتى لا يعيده الدمج مع الويندوز. */
    suspend fun tombSetting(section: String, id: String) {
        val tb = tombstones(); val sec = tb.optJSONObject(section) ?: JSONObject().also { tb.put(section, it) }
        sec.put(id, isoNow()); tombsChanged()
    }

    /** يضع نسخة من العنصر في السلة (تبقى 3 أيام) ويسجّل شاهد حذف حتى لا تعيده الأجهزة الأخرى. */
    suspend fun moveToTrash(section: String, data: JSONObject, label: String, by: String, details: String = "") {
        val now = isoNow(); val id = data.optString("id")
        val entry = JSONObject().put("id", "d_${section}_${id}_${System.currentTimeMillis()}_${(1000..9999).random().toString(36)}")
            .put("section", section).put("entityId", id).put("label", label).put("data", JSONObject(data.toString()))
            .put("deletedAt", now).put("reason", "deleted").put("deletedBy", by)
            .put("explain", JSONObject().put("kind", "deleted").put("actor", by))
        if (details.isNotEmpty()) entry.put("details", details)
        val old = trash(); val na = JSONArray(); na.put(entry)
        val cutoff = System.currentTimeMillis() - 3L * 86400000L
        for (i in 0 until old.length()) { val e = old.optJSONObject(i) ?: continue; if (isoMillis(e.optString("deletedAt")) >= cutoff) na.put(e) }
        setTrash(na)
        val t = tombstones(); val sec = t.optJSONObject(section) ?: JSONObject().also { t.put(section, it) }
        sec.put(id, now); tombsChanged()
    }

    suspend fun commit() {
        if (delta) {
            for ((_, p) in dirty) Cloud.upsertDoc(cfg, "r_${p.first}", p.second.optString("id"), p.second)
            val so = settingsObj
            if (settingsDirty && so != null) Cloud.upsertDoc(cfg, "r_meta", "settings", JSONObject().put("v", so))
            val ta = trashArr; if (trashDirty && ta != null) Cloud.upsertDoc(cfg, "r_meta", "trash", JSONObject().put("v", ta))
            val tb = tombObj; if (tombDirty && tb != null) Cloud.upsertDoc(cfg, "r_meta", "tombstones", JSONObject().put("v", tb))
        } else {
            trashArr?.let { if (trashDirty) doc.put("trash", it) }
            tombObj?.let { if (tombDirty) doc.put("tombstones", it) }
            Cloud.upsertDoc(cfg, "stores", docId, doc)
        }
    }
}

object Tg {
    /** إشعار تليجرام (إن كان مفعّلاً للمتجر). لا يُفشل العملية أبداً. */
    suspend fun notify(s: Session, settings: JSONObject, event: String, storeText: String?, customerId: String?, customerText: String?) {
        try {
            if (!s.tgOk || !settings.optBoolean("enableTelegram", true)) return
            val tg = settings.optJSONObject("telegram") ?: return
            val secret = tg.optString("secret")
            if (!tg.optBoolean("enabled", false) || secret.isEmpty()) return
            val text = if (tg.optJSONObject("events")?.optBoolean(event, true) != false) storeText else null
            val ct = if (tg.optBoolean("customerNotifications", true)) customerText else null
            if (text == null && ct == null) return
            val body = JSONObject().put("action", "notify").put("storeUid", s.uid).put("secret", secret)
            if (text != null) body.put("text", text)
            if (customerId != null && ct != null) body.put("customerId", customerId).put("customerText", ct)
            withContext(Dispatchers.IO) { Cloud.postJson(CloudCfg.MAIN.url + "/functions/v1/telegram-bot", CloudCfg.MAIN.key, body) }
        } catch (e: Exception) { /* اختياري */ }
    }

    fun head(s: Session, title: String): String = "$title" + (if (s.storeName.isNotEmpty()) " — " + esc(s.storeName) else "")
    fun e(v: String) = esc(v)
}

object Ops {
    private fun custDebt(c: JSONObject, d: Double, iso: String) { c.put("totalDebt", c.optDouble("totalDebt", 0.0) + d).put("updatedAt", iso) }
    private fun cur(st: JSONObject) = st.optString("currency", "د.ع").ifEmpty { "د.ع" }

    /** دفعة عامة على الزبون كله. */
    suspend fun recordPayment(s: Session, customer: Cust, amount: Double, notes: String, employee: String = ""): String {
        if (!(amount > 0)) throw CloudException("أدخل مبلغاً صحيحاً.")
        val tx = Tx(s).init()
        val c = tx.find("customers", customer.id) ?: throw CloudException("الزبون لم يعد موجوداً.")
        val iso = isoNow(); val ts = System.currentTimeMillis(); val rec = "REC-$ts"
        custDebt(c, -amount, iso); tx.touch("customers", c)
        tx.add("payments", JSONObject().put("id", "pay_$ts").put("customerId", customer.id).put("customerName", customer.name)
            .put("amount", amount).put("date", iso).put("notes", notes.trim()).put("receiptNumber", rec).also { o -> if (employee.isNotBlank()) o.put("employee", employee.trim().take(80)) else if (Audit.actor != "—") o.put("employee", Audit.actor) })
        tx.commit()
        val st = tx.settings(); val cu = cur(st); val left = c.optDouble("totalDebt", 0.0)
        val body = listOf(Tg.head(s, "💵 <b>تسديد دين</b>"), "👤 الزبون: ${Tg.e(customer.name)}", "المبلغ المسدَّد: <b>${fm(amount)} $cu</b>",
            "المتبقي عليه: <b>${fm(left)} $cu</b>", if (notes.isNotBlank()) "📝 ${Tg.e(notes.trim())}" else "", "🧾 سند: <code>$rec</code>").filter { it.isNotEmpty() }.joinToString("\n")
        Tg.notify(s, st, "debtPayment", body, customer.id, body)
        return rec
    }

    /** تسديد قوائم محددة: المبلغ يُوزَّع على كل قائمة. */
    suspend fun payInvoices(s: Session, customer: Cust, allocs: List<Pair<Inv, Double>>, notes: String, employee: String = ""): String {
        if (allocs.isEmpty()) throw CloudException("اختر قائمة واحدة على الأقل.")
        val tx = Tx(s).init()
        val c = tx.find("customers", customer.id) ?: throw CloudException("الزبون لم يعد موجوداً.")
        val iso = isoNow(); val ts = System.currentTimeMillis(); val rec = "REC-$ts"
        val al = JSONArray(); var total = 0.0
        for ((iv, amt0) in allocs) {
            val amt = r3(amt0)
            val o = tx.find("invoices", iv.id) ?: throw CloudException("القائمة ${iv.number} لم تعد موجودة.")
            if (o.optString("customerId") != customer.id) throw CloudException("القائمة ${iv.number} لا تخص هذا الزبون.")
            if (o.optString("status") == "returned" || !o.optBoolean("debtApplied", true)) throw CloudException("القائمة ${iv.number} غير قابلة للتسديد.")
            val rem = o.optDouble("remainingAmount", 0.0)
            if (!(amt > 0)) throw CloudException("أدخل مبلغاً صحيحاً للقائمة ${iv.number}.")
            if (amt > rem + 0.0001) throw CloudException("مبلغ القائمة ${iv.number} أكبر من متبقيها (${fm(rem)}).")
            val newRem = Math.max(0.0, r3(rem - amt))
            val st = o.optString("status")
            o.put("remainingAmount", newRem).put("paidAmount", o.optDouble("paidAmount", 0.0) + amt).put("updatedAt", iso)
            if (st != "partially_returned") o.put("status", if (newRem == 0.0) "paid" else "partial")
            tx.touch("invoices", o)
            al.put(JSONObject().put("invoiceId", iv.id).put("invoiceNumber", iv.number).put("amount", amt))
            total += amt
        }
        val label = "تسديد قوائم: " + allocs.joinToString("، ") { "${it.first.number} (${fm(it.second)})" }
        custDebt(c, -total, iso); tx.touch("customers", c)
        tx.add("payments", JSONObject().put("id", "pay_$ts").put("customerId", customer.id).put("customerName", customer.name)
            .put("amount", total).put("date", iso).put("notes", listOf(label, notes.trim()).filter { it.isNotEmpty() }.joinToString(" — "))
            .put("receiptNumber", rec).put("allocations", al).also { o -> if (employee.isNotBlank()) o.put("employee", employee.trim().take(80)) else if (Audit.actor != "—") o.put("employee", Audit.actor) })
        tx.commit()
        Audit.log(s, "تسديد عدة قوائم", customer.name + " · " + total.toLong() + " · " + allocs.joinToString(",") { it.first.number })
        val st = tx.settings(); val cu = cur(st)
        val body = listOf(Tg.head(s, "💵 <b>تسديد دين</b>"), "👤 الزبون: ${Tg.e(customer.name)}", "المبلغ المسدَّد: <b>${fm(total)} $cu</b>",
            "المتبقي عليه: <b>${fm(c.optDouble("totalDebt", 0.0))} $cu</b>", "📝 ${Tg.e(label)}", "🧾 سند: <code>$rec</code>").joinToString("\n")
        Tg.notify(s, st, "debtPayment", body, customer.id, body)
        return rec
    }

    /** إلغاء سند تسديد: يُعاد الدين للزبون وتُعاد المبالغ الموزّعة للقوائم. */
    suspend fun voidPayment(s: Session, paymentId: String) {
        val tx = Tx(s).init()
        val p = tx.find("payments", paymentId) ?: throw CloudException("السند غير موجود.")
        if (p.optBoolean("voided", false)) throw CloudException("السند ملغى مسبقاً.")
        val iso = isoNow(); val amount = p.optDouble("amount", 0.0)
        p.put("voided", true).put("voidedAt", iso); tx.touch("payments", p)
        val c = tx.find("customers", p.optString("customerId"))
        if (c != null) { custDebt(c, amount, iso); tx.touch("customers", c) }
        val al = p.optJSONArray("allocations")
        if (al != null) for (i in 0 until al.length()) {
            val a = al.optJSONObject(i) ?: continue
            val inv = tx.find("invoices", a.optString("invoiceId")) ?: continue
            val back = a.optDouble("amount", 0.0)
            val paidNow = Math.max(0.0, inv.optDouble("paidAmount", 0.0) - back)
            inv.put("remainingAmount", inv.optDouble("remainingAmount", 0.0) + back).put("paidAmount", paidNow).put("updatedAt", iso)
            if (inv.optString("status") != "partially_returned") inv.put("status", if (paidNow > 0) "partial" else "unpaid")
            tx.touch("invoices", inv)
        }
        tx.commit()
        Audit.log(s, "إلغاء سند تسديد", (p.optString("customerName")) + " · " + amount.toLong() + " · " + p.optString("receiptNumber"))
    }

    /** دين يدوي: يزيد دين الزبون ويُسجَّل في إعدادات المتجر كما في تطبيق الويب. */
    suspend fun addManualDebt(s: Session, customer: Cust, amount: Double, notes: String, employee: String = ""): String {
        val amt = r3(amount)
        if (!(amt > 0)) throw CloudException("أدخل مبلغاً صحيحاً.")
        val tx = Tx(s).init()
        val c = tx.find("customers", customer.id) ?: throw CloudException("الزبون لم يعد موجوداً.")
        val iso = isoNow(); val ts = System.currentTimeMillis(); val rec = "DBT-$ts"
        custDebt(c, amt, iso); tx.touch("customers", c)
        val st = tx.settings()
        val old = st.optJSONArray("customerDebtEntries") ?: JSONArray()
        val na = JSONArray()
        na.put(JSONObject().put("id", "dbt_" + ts.toString(36) + (1000..9999).random()).put("customerId", customer.id).put("customerName", customer.name)
            .put("amount", amt).put("date", iso).put("notes", notes.trim()).put("receiptNumber", rec).also { o -> if (employee.isNotBlank()) o.put("employee", employee.trim().take(80)) else if (Audit.actor != "—") o.put("employee", Audit.actor) })
        for (i in 0 until old.length()) na.put(old.get(i))
        st.put("customerDebtEntries", na); tx.settingsChanged()
        tx.commit()
        val cu = cur(st)
        val body = listOf(Tg.head(s, "📌 <b>دين مضاف يدوياً</b>"), "👤 الزبون: ${Tg.e(customer.name)}", "المبلغ المضاف: <b>${fm(amt)} $cu</b>",
            "إجمالي الدين عليه الآن: <b>${fm(c.optDouble("totalDebt", 0.0))} $cu</b>", if (notes.isNotBlank()) "📝 ${Tg.e(notes.trim())}" else "", "🧾 <code>$rec</code>").filter { it.isNotEmpty() }.joinToString("\n")
        Tg.notify(s, st, "manualDebt", body, customer.id, body)
        return rec
    }

    suspend fun deleteManualDebt(s: Session, entryId: String) {
        val tx = Tx(s).init()
        val st = tx.settings()
        val old = st.optJSONArray("customerDebtEntries") ?: JSONArray()
        val na = JSONArray(); var found: JSONObject? = null
        for (i in 0 until old.length()) { val o = old.optJSONObject(i); if (o != null && o.optString("id") == entryId) found = o else na.put(old.get(i)) }
        val e = found ?: throw CloudException("القيد غير موجود.")
        val c = tx.find("customers", e.optString("customerId"))
        if (c != null) { custDebt(c, -e.optDouble("amount", 0.0), isoNow()); tx.touch("customers", c) }
        st.put("customerDebtEntries", na); tx.settingsChanged()
        tx.tombSetting("debts", entryId)
        tx.commit()
        Audit.log(s, "حذف دين يدوي", e.optString("customerName") + " · " + e.optDouble("amount", 0.0).toLong() + " · " + e.optString("receiptNumber"))
    }

    /** تعديل كميات المخزن (حجز/إلغاء حجز). */
    suspend fun adjustStock(s: Session, changes: List<Pair<String, Double>>) {
        if (changes.isEmpty()) return
        val tx = Tx(s).init(); val iso = isoNow()
        for ((id, d) in changes) {
            val p = tx.find("products", id) ?: continue
            p.put("stock", Math.max(0.0, r3(p.optDouble("stock", 0.0) + d))).put("updatedAt", iso)
            tx.touch("products", p)
        }
        tx.commit()
    }

    suspend fun addDeliveryCompany(s: Session, name: String): Pair<String, String> {
        val tx = Tx(s).init(); val st = tx.settings()
        val a = st.optJSONArray("deliveryCompanies") ?: JSONArray().also { st.put("deliveryCompanies", it) }
        val id = "dc_" + System.currentTimeMillis().toString(36)
        a.put(JSONObject().put("id", id).put("name", name.trim()))
        tx.settingsChanged(); tx.commit()
        return id to name.trim()
    }

    /** إرجاع مواد من قائمة (جزئي أو كامل) بنفس منطق تطبيق الويب. */
    suspend fun returnItems(s: Session, invoiceId: String, qtys: Map<Int, Double>, reason: String): Double {
        val tx = Tx(s).init()
        val inv = tx.find("invoices", invoiceId) ?: throw CloudException("القائمة غير موجودة.")
        if (inv.optString("status") == "returned") throw CloudException("القائمة مُرجَعة بالكامل.")
        val items = inv.optJSONArray("items") ?: JSONArray()
        val iso = isoNow()
        var refundTotal = 0.0; var costRed = 0.0
        val records = JSONArray()
        for ((idx, q) in qtys) {
            if (q <= 0) continue
            val it = items.optJSONObject(idx) ?: continue
            if (it.optBoolean("isGift", false) && it.optString("promoLabel").isNotEmpty()) continue
            val qty0 = it.optDouble("quantity", 0.0)
            val cur = it.optDouble("returnedQuantity", 0.0)
            val qty = Math.min(q, Math.max(0.0, qty0 - cur))
            if (qty <= 0) continue
            val up = it.optDouble("unitPrice", 0.0); val disc = it.optDouble("discount", 0.0)
            val net = if (disc == 0.0 || qty0 == 0.0) up else Math.max(0.0, (up * qty0 - disc) / qty0)
            val refund = Math.round(qty * net).toDouble()
            val cost = it.optDouble("costPrice", 0.0)
            refundTotal += refund; costRed += qty * cost
            val mult = if (it.optString("unitType") == "carton" && it.optDouble("piecesPerCarton", 0.0) > 0) it.optDouble("piecesPerCarton") else 1.0
            val p = tx.find("products", it.optString("productId"))
            if (p != null) { p.put("stock", Math.max(0.0, r3(p.optDouble("stock", 0.0) + qty * mult))).put("updatedAt", iso); tx.touch("products", p) }
            // الأرقام التسلسلية: يُعاد آخر ما لم يُرجع منها إلى المتاح
            val sold = serialsOf(it)
            if (sold.isNotEmpty()) {
                val back0 = serialsOf(JSONObject().put("serials", it.optJSONArray("returnedSerials") ?: JSONArray()))
                val pool = sold.filter { x -> x !in back0 }
                val back = pool.takeLast(Math.round(qty * mult).toInt())
                if (p != null && back.isNotEmpty()) {
                    val cur = serialsOf(p)
                    p.put("serials", JSONArray(cur + back.filter { x -> x !in cur })); tx.touch("products", p)
                }
                it.put("returnedSerials", JSONArray(back0 + back))
            }
            records.put(JSONObject().put("id", "ret_" + System.currentTimeMillis() + "_" + idx).put("productId", it.optString("productId"))
                .put("productName", it.optString("productName", it.optString("name", "مادة"))).put("code", it.optString("code")).put("unit", it.optString("unit", "قطعة"))
                .put("quantity", qty).put("unitPrice", up).put("costPrice", cost).put("refundAmount", refund)
                .put("reason", reason.trim().ifEmpty { "رغبة الزبون / تبديل" }).put("notes", "").put("returnedAt", iso).put("returnedBy", s.displayName))
            it.put("returnedQuantity", cur + qty)
        }
        if (records.length() == 0) throw CloudException("حدّد كمية صالحة للإرجاع.")
        var all = true
        for (i in 0 until items.length()) { val it = items.optJSONObject(i) ?: continue; if (it.optDouble("returnedQuantity", 0.0) < it.optDouble("quantity", 0.0)) all = false }
        val remaining = inv.optDouble("remainingAmount", 0.0)
        val debtRed = if (remaining > 0) Math.min(remaining, refundTotal) else 0.0
        val cashRefund = Math.max(0.0, refundTotal - debtRed)
        val cid = inv.optString("customerId")
        if (debtRed > 0 && cid.isNotEmpty()) { tx.find("customers", cid)?.let { custDebt(it, -debtRed, iso); tx.touch("customers", it) } }
        val oldRet = inv.optJSONArray("returnedItems") ?: JSONArray()
        for (i in 0 until records.length()) oldRet.put(records.get(i))
        inv.put("items", items)
            .put("subtotal", Math.max(0.0, inv.optDouble("subtotal", inv.optDouble("total", 0.0)) - refundTotal))
            .put("total", Math.max(0.0, inv.optDouble("total", 0.0) - refundTotal))
            .put("paidAmount", Math.max(0.0, inv.optDouble("paidAmount", 0.0) - cashRefund))
            .put("remainingAmount", Math.max(0.0, remaining - debtRed))
            .put("totalCost", Math.max(0.0, inv.optDouble("totalCost", 0.0) - costRed))
            .put("netProfit", Math.max(0.0, inv.optDouble("netProfit", 0.0) - (refundTotal - costRed)))
            .put("totalReturnedAmount", inv.optDouble("totalReturnedAmount", 0.0) + refundTotal)
            .put("returnedItems", oldRet).put("status", if (all) "returned" else "partially_returned")
            .put("isPartiallyReturned", !all).put("updatedAt", iso)
        tx.touch("invoices", inv)
        if (all && cid.isNotEmpty()) { val d = Loyalty.reverseDelta(inv); if (d != 0.0) tx.find("customers", cid)?.let { c -> c.put("loyaltyPoints", Math.max(0.0, Math.round((c.optDouble("loyaltyPoints", 0.0) + d) * 1e6) / 1e6)).put("updatedAt", iso); tx.touch("customers", c) } }
        tx.commit()
        Audit.log(s, "إرجاع فاتورة", inv.optString("invoiceNumber") + " · " + inv.optString("customerName", "بلا زبون").ifEmpty { "بلا زبون" } + " · " + refundTotal.toLong() + (if (reason.isNotBlank()) " · " + reason else ""))
        val st = tx.settings(); val cu = cur(st)
        val body = listOf(Tg.head(s, "↩️ <b>إرجاع من قائمة</b>"), "🧾 القائمة: <code>${Tg.e(inv.optString("invoiceNumber"))}</code>",
            "المبلغ المُرجَع: <b>${fm(refundTotal)} $cu</b>", "📝 السبب: ${Tg.e(reason.ifBlank { "غير مذكور" })}").joinToString("\n")
        Tg.notify(s, st, if (all) "invoiceReturnedFull" else "invoiceReturnedPartial", body, null, null)
        return refundTotal
    }
}

/** رسالة خطأ مفهومة للمستخدم، بلا تفاصيل تقنية (عناوين السحابة أو رموز داخلية). */
val Throwable.msg: String
    get() = when (this) {
        is CloudException -> message?.let { m ->
            when {
                m.startsWith("HTTP ") -> "تعذّر تنفيذ الطلب على السحابة (رمز ${m.removePrefix("HTTP ")}). حاول مرة أخرى."
                Regex("^[a-z0-9_]+$").matches(m) -> "حدث خطأ أثناء الاتصال بالخدمة. حاول مرة أخرى."
                else -> m
            }
        } ?: "حدث خطأ. حاول مرة أخرى."
        is java.net.SocketTimeoutException -> "الإنترنت بطيء جداً ولم يكتمل الطلب. انتقل إلى شبكة أقوى ثم أعد المحاولة."
        is java.io.IOException -> "تعذّر الاتصال بالسحابة. تحقق من الإنترنت ثم أعد المحاولة."
        is SecurityException -> "لا يوجد إذن لتنفيذ هذا الإجراء."
        else -> "حدث خطأ غير متوقع. حاول مرة أخرى."
    }
