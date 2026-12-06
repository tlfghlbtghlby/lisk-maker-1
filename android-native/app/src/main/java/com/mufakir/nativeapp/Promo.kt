package com.mufakir.nativeapp

import org.json.JSONArray
import org.json.JSONObject
import androidx.compose.foundation.layout.size
import androidx.compose.ui.unit.dp

/** نقل حرفي لـ applyPromotions في src/utils/promotions.ts (العروض والخصومات على السلة). */
object Promo {
    class Res(val items: List<JSONObject>, val discountTotal: Double, val showDiscountColumn: Boolean, val showGiftColumn: Boolean, val notes: List<String>)
    private fun g(v: Double) = java.text.NumberFormat.getInstance(java.util.Locale.US).format(v)
    private fun n(v: Double) = if (v % 1.0 == 0.0) v.toLong().toString() else v.toString()

    fun ids(p: JSONObject): List<String> {
        val a = p.optJSONArray("productIds")
        return if (a != null && a.length() > 0) (0 until a.length()).map { a.optString(it) } else listOf(p.optString("productId"))
    }
    private fun groupKey(p: JSONObject) = ids(p).sorted().joinToString("|")

    fun describe(p: JSONObject): String {
        val pn = p.optJSONArray("productNames")
        val name = if (pn != null && pn.length() > 1) (0 until pn.length()).joinToString(" / ") { pn.optString(it) } else p.optString("productName")
        val v = p.optDouble("discountValue", 0.0).let { if (it.isNaN()) 0.0 else it }
        val pct = p.optString("discountType") == "percent"
        val total = p.optString("discountScope") == "total"
        val buy = p.optInt("buyQty", 0); val get = p.optInt("getQty", 0)
        return when (p.optString("kind")) {
            "discount" -> if (pct) "خصم ${n(v)}% على $name" else "خصم ${g(v)} د.ع لكل قطعة من $name"
            "qty_discount" -> {
                val how = if (pct) "${n(v)}%" else if (total) "${g(v)} د.ع" else "${g(v)} د.ع لكل قطعة"
                if (p.has("discountRepeat") && !p.optBoolean("discountRepeat", true)) "عند أخذ $buy قطع فأكثر من $name: خصم $how"
                else "كل $buy قطع من $name: خصم " + (if (pct) how else if (total) "${g(v)} د.ع للمجموعة" else how)
            }
            "bonus_same" -> "$buy+$get من $name (قطع مجانية إضافية)"
            "bonus_other" -> "$buy من $name + $get من ${p.optString("rewardProductName").ifEmpty { "مادة أخرى" }} مجاناً"
            "nth_free" -> "$buy من $name والـ $get التالية مجانية"
            else -> ""
        }
    }

    private fun pieces(it: JSONObject): Double {
        if (it.optBoolean("isWeighted", false)) return 0.0
        if (it.has("deductedPieces")) return it.optDouble("deductedPieces", 0.0)
        val m = if (it.optString("unitType") == "carton") Math.max(1.0, it.optDouble("piecesPerCarton", 1.0)) else 1.0
        return it.optDouble("quantity", 0.0) * m
    }
    private fun div(it: JSONObject) = if (it.optString("unitType") == "carton") Math.max(1.0, it.optDouble("piecesPerCarton", 1.0)) else 1.0
    private fun JSONObject.d(k: String) = optDouble(k, 0.0).let { if (it.isNaN()) 0.0 else it }

    fun apply(cart: List<JSONObject>, promotions: JSONArray?, product: (String) -> JSONObject?, settings: JSONObject): Res {
        val discountDisplay = if (settings.optString("promoDiscountDisplay") == "hidden") "hidden" else "column"
        val offerDisplay = settings.optString("promoOfferDisplay").ifEmpty { "gift_column" }
        val base = HashMap<JSONObject, Double>()
        val items = cart.map { src ->
            val o = JSONObject(src.toString())
            val b = if (o.optBoolean("isGift", false)) 0.0 else if (o.has("total")) o.d("total") + o.d("discount") else o.d("unitPrice") * o.d("quantity")
            listOf("discount", "discountIsOffer", "giftQty", "hiddenFromPrint", "promoLabel").forEach { o.remove(it) }
            o.put("total", b); base[o] = b; o
        }
        val active = (0 until (promotions?.length() ?: 0)).mapNotNull { promotions!!.optJSONObject(it) }.filter { promoStatus(it) == "running" }
        val notes = ArrayList<String>()
        val gifts = ArrayList<JSONObject>()
        if (active.isEmpty()) return Res(items, 0.0, false, false, notes)
        fun bs(o: JSONObject) = base[o] ?: 0.0
        fun repeat(p: JSONObject) = !(p.has("discountRepeat") && !p.optBoolean("discountRepeat", true))

        val bestTier = HashMap<String, String>()
        run {
            val tiers = HashMap<String, Pair<String, Int>>()
            for (p in active) {
                if (p.optString("kind") != "qty_discount" || repeat(p)) continue
                val min = Math.max(1, Math.floor(p.d("buyQty")).toInt())
                val gids = ids(p)
                val pcs = items.filter { gids.contains(it.optString("productId")) && !it.optBoolean("isGift", false) }.sumOf { pieces(it) }
                if (pcs < min) continue
                val gk = groupKey(p); val cur = tiers[gk]
                if (cur == null || min > cur.second) tiers[gk] = p.optString("id") to min
            }
            tiers.forEach { (k, v) -> bestTier[k] = v.first }
        }
        run {
            val groups = LinkedHashMap<String, MutableList<JSONObject>>()
            active.filter { it.optString("kind") == "qty_discount" && repeat(it) }.forEach { groups.getOrPut(groupKey(it)) { ArrayList() }.add(it) }
            for (plist in groups.values) {
                val gids = ids(plist[0])
                val lines = items.filter { gids.contains(it.optString("productId")) && !it.optBoolean("isGift", false) && !it.optBoolean("isCustomPrice", false) }
                val totalPieces = lines.sumOf { pieces(it) }; val totalBase = lines.sumOf { bs(it) }
                if (totalPieces <= 0 || totalBase <= 0) continue
                val avg = totalBase / totalPieces
                val tiers = plist.map { Triple(it, Math.max(1, Math.floor(it.d("buyQty")).toInt()), Math.max(0.0, it.d("discountValue"))) }.filter { it.third > 0 }.sortedByDescending { it.second }
                var remaining = totalPieces
                for ((p, min, v) in tiers) {
                    val gr = Math.floor(remaining / min).toInt()
                    if (gr <= 0) continue
                    remaining -= gr * min
                    val per = if (p.optString("discountType") == "percent") avg * min * Math.min(100.0, v) / 100 else if (p.optString("discountScope") == "total") v else v * min
                    val D = Math.round(per * gr).toDouble()
                    if (D <= 0) continue
                    var sum = 0.0
                    lines.forEachIndexed { i, it ->
                        val b = bs(it); val room = b - it.d("discount")
                        val share = if (i == lines.size - 1) D - sum else Math.round(D * b / totalBase).toDouble()
                        val d = Math.max(0.0, Math.min(room, share))
                        if (d <= 0) return@forEachIndexed
                        it.put("discount", it.d("discount") + d); it.put("total", Math.max(0.0, b - it.d("discount"))); it.put("promoLabel", describe(p))
                        sum += d
                    }
                    if (sum > 0) notes.add("${describe(p)} ×$gr: -${g(sum)}")
                }
            }
        }
        for (p in active) {
            val grp = ids(p)
            val lines = items.filter { grp.contains(it.optString("productId")) && !it.optBoolean("isGift", false) }
            if (lines.isEmpty()) continue
            val asc = compareBy<JSONObject> { it.d("unitPrice") / div(it) }
            val kind = p.optString("kind")
            if (kind == "discount") {
                val value = Math.max(0.0, p.d("discountValue")); if (value <= 0) continue
                var sum = 0.0
                for (it in lines) {
                    if (it.optBoolean("isCustomPrice", false)) continue
                    val b = bs(it)
                    var d = if (p.optString("discountType") == "percent") b * Math.min(100.0, value) / 100 else value * div(it) * it.d("quantity")
                    d = Math.min(b, Math.round(d).toDouble())
                    if (d <= 0) continue
                    it.put("discount", it.d("discount") + d); it.put("total", Math.max(0.0, b - it.d("discount"))); it.put("promoLabel", describe(p))
                    sum += d
                }
                if (sum > 0) notes.add("${describe(p)}: -${g(sum)}")
                continue
            }
            if (kind == "qty_discount") {
                if (repeat(p)) continue
                if (bestTier[groupKey(p)] != p.optString("id")) continue
                val value = Math.max(0.0, p.d("discountValue")); if (value <= 0) continue
                var rem = value; var sum = 0.0
                for (it in lines) {
                    if (it.optBoolean("isCustomPrice", false)) continue
                    val b = bs(it)
                    var d = if (p.optString("discountType") == "percent") b * Math.min(100.0, value) / 100 else if (p.optString("discountScope") == "total") rem else value * div(it) * it.d("quantity")
                    d = Math.min(b - it.d("discount"), Math.round(d).toDouble())
                    if (d <= 0) continue
                    if (p.optString("discountType") != "percent" && p.optString("discountScope") == "total") rem -= d
                    it.put("discount", it.d("discount") + d); it.put("total", Math.max(0.0, b - it.d("discount"))); it.put("promoLabel", describe(p))
                    sum += d
                }
                if (sum > 0) notes.add("${describe(p)}: -${g(sum)}")
                continue
            }
            val buy = Math.max(1, Math.floor(p.d("buyQty")).toInt()); val get = Math.max(1, Math.floor(p.d("getQty")).toInt())
            val totalPieces = lines.sumOf { pieces(it) }
            if (kind == "nth_free") {
                val freeTotal = Math.floor(totalPieces / (buy + get)) * get
                if (freeTotal <= 0) continue
                var left = freeTotal
                for (it in lines.sortedWith(asc)) {
                    if (left <= 0) break
                    val free = Math.min(left, pieces(it)); if (free <= 0) continue
                    val b = bs(it)
                    val d = Math.min(b - it.d("discount"), Math.round(free * it.d("unitPrice") / div(it)).toDouble())
                    it.put("discount", it.d("discount") + d); it.put("discountIsOffer", true); it.put("total", Math.max(0.0, b - it.d("discount")))
                    if (offerDisplay == "gift_column") it.put("giftQty", it.d("giftQty") + free)
                    it.put("promoLabel", describe(p))
                    left -= free
                }
                notes.add("${describe(p)}: ${n(freeTotal)} قطعة مجانية")
                continue
            }
            val free = Math.floor(totalPieces / buy) * get
            if (free <= 0) continue
            val cheapest = lines.sortedWith(asc)[0]
            val rewardId = if (kind == "bonus_other") p.optString("rewardProductId") else cheapest.optString("productId")
            if (rewardId.isEmpty()) continue
            val rp = product(rewardId)
            val isSame = kind != "bonus_other"
            val ref = if (kind == "bonus_other") lines[0] else cheapest
            val gift = JSONObject().put("productId", rewardId)
                .put("productName", rp?.optString("name")?.ifEmpty { null } ?: p.optString("rewardProductName").ifEmpty { ref.optString("productName") })
                .put("code", rp?.optString("code") ?: ref.optString("code")).put("unit", rp?.optString("unit")?.ifEmpty { null } ?: ref.optString("unit"))
                .put("priceType", "retail").put("unitType", "piece").put("piecesPerCarton", rp?.optDouble("piecesPerCarton", 1.0)?.takeIf { it > 0 } ?: 1.0)
                .put("deductedPieces", free).put("costPrice", if (rp != null && rp.has("costPrice")) rp.d("costPrice") else ref.d("costPrice") / div(ref))
                .put("unitPrice", 0).put("quantity", free).put("total", 0).put("isGift", true).put("notes", "هدية").put("promoLabel", describe(p))
            gift.put("name", gift.optString("productName"))
            if (offerDisplay == "hidden") gift.put("hiddenFromPrint", true)
            else if (offerDisplay == "gift_column") {
                if (isSame) { ref.put("giftQty", ref.d("giftQty") + free); gift.put("hiddenFromPrint", true) } else gift.put("giftQty", free)
            }
            gifts.add(gift)
            notes.add("${describe(p)}: +${n(free)} ${gift.optString("productName")} مجاناً")
        }
        val all = items + gifts
        val discountTotal = items.sumOf { it.d("discount") }
        return Res(all, discountTotal,
            discountDisplay == "column" && items.any { it.d("discount") > 0 && !it.optBoolean("discountIsOffer", false) },
            offerDisplay == "gift_column" && all.any { it.d("giftQty") > 0 }, notes)
    }

    /** سعر القطعة بعد «الخصم الطبيعي» (نوع discount) أو null إن لم يوجد. */
    fun simpleDiscounted(productId: String, price: Double, promotions: JSONArray?): Double? {
        if (promotions == null || !(price > 0)) return null
        var d = 0.0; var any = false
        for (i in 0 until promotions.length()) {
            val p = promotions.optJSONObject(i) ?: continue
            if (p.optString("kind") != "discount" || promoStatus(p) != "running" || !ids(p).contains(productId)) continue
            val v = Math.max(0.0, p.d("discountValue")); any = true
            d += if (p.optString("discountType") == "percent") Math.round(price * Math.min(100.0, v) / 100).toDouble() else v
        }
        val out = Math.max(0.0, price - d)
        return if (any && out < price) out else null
    }
}

/** السعر مع الخصم الطبيعي: القديم مشطوب والجديد بارز. */
@androidx.compose.runtime.Composable
fun DiscPrice(price: Double, disc: Double?, size: Int = 14) {
    val cs = androidx.compose.material3.MaterialTheme.colorScheme
    val f = { v: Double -> java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v)) }
    if (disc == null) { androidx.compose.material3.Text(f(price), fontSize = size.toFloat().let { androidx.compose.ui.unit.TextUnit(it, androidx.compose.ui.unit.TextUnitType.Sp) }, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold, color = cs.onSurface); return }
    androidx.compose.foundation.layout.Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        androidx.compose.material3.Text(f(price), fontSize = androidx.compose.ui.unit.TextUnit((size - 3).toFloat(), androidx.compose.ui.unit.TextUnitType.Sp), color = cs.onSurfaceVariant,
            style = androidx.compose.ui.text.TextStyle(textDecoration = androidx.compose.ui.text.style.TextDecoration.LineThrough))
        androidx.compose.foundation.layout.Spacer(androidx.compose.ui.Modifier.size(6.dp))
        androidx.compose.material3.Text(f(disc), fontSize = androidx.compose.ui.unit.TextUnit(size.toFloat(), androidx.compose.ui.unit.TextUnitType.Sp), fontWeight = androidx.compose.ui.text.font.FontWeight.Bold, color = cs.error)
    }
}
