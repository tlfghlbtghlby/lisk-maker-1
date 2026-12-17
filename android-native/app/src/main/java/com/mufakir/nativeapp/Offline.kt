package com.mufakir.nativeapp

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** قوائم بيع حُفظت على الجهاز أثناء انقطاع الإنترنت، وتُرسل تلقائياً عند عودته. */
object PendingSales {
    private fun file(ctx: Context, uid: String) = File(ctx.filesDir, "pending_sales_$uid.json")
    fun cacheFile(ctx: Context, uid: String) = File(ctx.filesDir, "store_cache_$uid.json")

    @Synchronized fun all(ctx: Context, uid: String): JSONArray = try { JSONArray(file(ctx, uid).readText()) } catch (e: Exception) { JSONArray() }
    fun count(ctx: Context, uid: String) = all(ctx, uid).length()

    @Synchronized private fun save(ctx: Context, uid: String, a: JSONArray) { file(ctx, uid).writeText(a.toString()) }

    fun add(ctx: Context, uid: String, lines: List<CartLine>, credit: Boolean, customerId: String?, discount: Double, paid: Double, shiftId: String?, repId: String?) {
        val a = all(ctx, uid)
        val ls = JSONArray()
        lines.forEach { l -> ls.put(JSONObject().put("id", l.p.id).put("name", l.p.name).put("qty", l.qty).put("type", l.priceType).put("price", l.unitPrice)) }
        a.put(JSONObject().put("key", "ps_" + System.currentTimeMillis()).put("lines", ls).put("credit", credit).put("customerId", customerId ?: "")
            .put("discount", discount).put("paid", paid).put("shiftId", shiftId ?: "").put("repId", repId ?: "").put("at", isoNow()))
        save(ctx, uid, a)
    }

    /** يرسل المعلّق بالترتيب؛ يتوقف عند أول انقطاع. يرجع (المرسَل، أخطاء). */
    suspend fun sync(ctx: Context, s: Session, sm: StoreSummary): Pair<Int, List<String>> {
        var sent = 0
        val errors = ArrayList<String>()
        while (true) {
            val a = all(ctx, s.uid)
            if (a.length() == 0) break
            val o = a.getJSONObject(0)
            val ls = o.getJSONArray("lines")
            val lines = (0 until ls.length()).map { i ->
                val x = ls.getJSONObject(i)
                val p = sm.items.firstOrNull { it.id == x.optString("id") } ?: Prod(x.optString("id"), "", emptyList(), x.optString("name"), "", x.optDouble("price"), 0.0)
                CartLine(p, x.optDouble("qty"), x.optString("type", "retail"), x.optDouble("price"))
            }
            val cust = sm.customersList.firstOrNull { it.id == o.optString("customerId") }
            try {
                StoreRepo.checkout(s, lines, o.optBoolean("credit"), cust, "", o.optDouble("discount"), o.optDouble("paid"),
                    o.optString("shiftId").ifEmpty { null }, o.optString("repId").ifEmpty { null })
                sent++
            } catch (e: java.io.IOException) {
                break
            } catch (e: Exception) {
                errors.add("تعذر إرسال قائمة محفوظة (${localTime(o.optString("at"))}): " + e.msg)
            }
            // إزالة الأولى (سواء أُرسلت أو رُفضت نهائياً)
            val b = all(ctx, s.uid); val na = JSONArray()
            for (i in 0 until b.length()) if (b.getJSONObject(i).optString("key") != o.optString("key")) na.put(b.get(i))
            save(ctx, s.uid, na)
        }
        return sent to errors
    }
}

/** مواد طُلب حذفها وتعذّر الوصول للسحابة: تُخفى فوراً ويُكمَل حذفها تلقائياً عند توفر الاتصال. */
object PendingDeletes {
    private fun file(ctx: Context, uid: String) = File(ctx.filesDir, "pending_deletes_$uid.json")
    @Synchronized fun all(ctx: Context, uid: String): JSONArray = try { JSONArray(file(ctx, uid).readText()) } catch (e: Exception) { JSONArray() }
    fun ids(ctx: Context, uid: String): Set<String> { val a = all(ctx, uid); return (0 until a.length()).map { a.getJSONObject(it).optString("id") }.toSet() }
    @Synchronized private fun save(ctx: Context, uid: String, a: JSONArray) { file(ctx, uid).writeText(a.toString()) }
    @Synchronized fun add(ctx: Context, uid: String, id: String, name: String) {
        val a = all(ctx, uid); if (ids(ctx, uid).contains(id)) return
        a.put(JSONObject().put("id", id).put("name", name)); save(ctx, uid, a)
    }
    @Synchronized private fun drop(ctx: Context, uid: String, id: String) {
        val a = all(ctx, uid); val na = JSONArray()
        for (i in 0 until a.length()) if (a.getJSONObject(i).optString("id") != id) na.put(a.get(i))
        save(ctx, uid, na)
    }

    /** يكمل الحذف المعلّق؛ يتوقف عند أول انقطاع. يرجع (المحذوف، رسائل أخطاء). */
    suspend fun sync(ctx: Context, s: Session, role: String): Pair<Int, List<String>> {
        var done = 0; val errors = ArrayList<String>()
        for (id in ids(ctx, s.uid).toList()) {
            val name = (0 until all(ctx, s.uid).length()).map { all(ctx, s.uid).getJSONObject(it) }.firstOrNull { it.optString("id") == id }?.optString("name") ?: ""
            try { InvoiceOps.deleteProduct(s, role, id); done++ }
            catch (e: java.io.IOException) { break }
            catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; if (e.message?.contains("غير موجودة") != true) errors.add("تعذر حذف «$name»: " + e.msg) }
            drop(ctx, s.uid, id)
        }
        return done to errors
    }
}
