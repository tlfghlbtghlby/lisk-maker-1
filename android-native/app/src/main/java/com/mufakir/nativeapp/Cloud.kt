package com.mufakir.nativeapp

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Base64
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** إعداد الاتصال بالسحابة (الرئيسية أو السحابة الخاصة بالمحل). */
data class CloudCfg(val url: String, val key: String, val delta: Boolean = false) {
    companion object {
        val MAIN = CloudCfg(
            "https://obodoxxzolgcwvzkkoua.supabase.co",
            "sb_publishable_0aNPlD59KqYsmVr8r_tMEw_wpgmlj2o",
        )
    }
}

class CloudException(msg: String) : Exception(msg)

/** طبقة REST خفيفة فوق جدول documents (نفس ما يستخدمه تطبيق الويب). */
object Cloud {
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    private fun get(cfg: CloudCfg, path: String): String {
        val c = URL(cfg.url + "/rest/v1/" + path).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15000
            c.readTimeout = 25000
            c.setRequestProperty("apikey", cfg.key)
            c.setRequestProperty("Authorization", "Bearer " + cfg.key)
            c.setRequestProperty("Accept", "application/json")
            val code = c.responseCode
            val body = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) throw CloudException("HTTP $code")
            return body
        } finally {
            c.disconnect()
        }
    }

    /** قراءة وثيقة واحدة؛ null إن لم توجد. */
    suspend fun getDoc(cfg: CloudCfg, collection: String, id: String): JSONObject? = withContext(Dispatchers.IO) {
        val body = get(cfg, "documents?collection=eq.${enc(collection)}&id=eq.${enc(id)}&select=data")
        val arr = JSONArray(body)
        if (arr.length() == 0) null else arr.getJSONObject(0).optJSONObject("data")
    }

    /** كل صفوف مجموعة (بدون المحذوفة) بصفحات من 1000: نظام التغييرات r_* للسحابة الخاصة. */
    suspend fun getRows(cfg: CloudCfg, collection: String): JSONArray = withContext(Dispatchers.IO) {
        val out = JSONArray()
        var off = 0
        while (true) {
            val arr = JSONArray(get(cfg, "documents?collection=eq.${enc(collection)}&select=id,data&order=id&limit=1000&offset=$off"))
            for (i in 0 until arr.length()) {
                val d = arr.getJSONObject(i).optJSONObject("data") ?: continue
                if (d.optBoolean("_deleted", false)) continue
                out.put(d)
            }
            if (arr.length() < 1000) break
            off += 1000
        }
        out
    }

    /** كتابة وثيقة (إنشاء أو استبدال) في جدول documents. */
    suspend fun upsertDoc(cfg: CloudCfg, collection: String, id: String, data: JSONObject) = withContext(Dispatchers.IO) {
        val c = URL(cfg.url + "/rest/v1/documents?on_conflict=collection,id").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 15000
            c.readTimeout = 30000
            c.doOutput = true
            c.setRequestProperty("apikey", cfg.key)
            c.setRequestProperty("Authorization", "Bearer " + cfg.key)
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal")
            val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())
            val row = JSONObject().put("collection", collection).put("id", id).put("data", data).put("updated_at", iso)
            c.outputStream.use { it.write(row.toString().toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            if (code !in 200..299) throw CloudException("HTTP $code")
        } finally { c.disconnect() }
    }

    /** بحث عن حساب بحقل داخل data (اسم المستخدم/الهاتف/البريد). */
    suspend fun findUser(field: String, value: String): JSONObject? = withContext(Dispatchers.IO) {
        val body = get(
            CloudCfg.MAIN,
            "documents?collection=eq.users&data->>${field}=eq.${enc(value)}&select=id,data&limit=1",
        )
        val arr = JSONArray(body)
        if (arr.length() == 0) null else {
            val row = arr.getJSONObject(0)
            val d = row.getJSONObject("data")
            if (!d.has("uid")) d.put("uid", row.getString("id"))
            d
        }
    }
}

/** التحقق من كلمة المرور بنفس صيغة تطبيق الويب: pbkdf2$<iter>$<salt b64>$<hash b64> (SHA-256). */
object Passwords {
    fun isHash(v: String?): Boolean = v != null && v.startsWith("pbkdf2$") && v.split("$").size == 4

    private fun pbkdf2(password: ByteArray, salt: ByteArray, iterations: Int, outLen: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(if (password.isEmpty()) ByteArray(1) else password, "HmacSHA256"))
        val out = ByteArray(outLen)
        var block = 1
        var pos = 0
        while (pos < outLen) {
            mac.update(salt)
            mac.update(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
            var u = mac.doFinal()
            val t = u.copyOf()
            for (i in 1 until iterations) {
                u = mac.doFinal(u)
                for (j in t.indices) t[j] = (t[j].toInt() xor u[j].toInt()).toByte()
            }
            val n = minOf(t.size, outLen - pos)
            System.arraycopy(t, 0, out, pos, n)
            pos += n
            block++
        }
        return out
    }

    suspend fun verify(password: String, stored: String): Boolean = withContext(Dispatchers.Default) {
        try {
            val p = stored.split("$")
            val iter = p[1].toInt()
            val salt = Base64.getDecoder().decode(p[2])
            val want = Base64.getDecoder().decode(p[3])
            val got = pbkdf2(password.toByteArray(Charsets.UTF_8), salt, iter, want.size)
            var diff = 0
            if (got.size != want.size) return@withContext false
            for (i in got.indices) diff = diff or (got[i].toInt() xor want[i].toInt())
            diff == 0
        } catch (e: Exception) {
            false
        }
    }

    /** يطابق checkRecordPassword في تطبيق الويب: تجزئة أو كلمة نصية قديمة. */
    suspend fun check(record: JSONObject, password: String): Boolean {
        val h = record.optString("passwordHash", "")
        if (isHash(h)) return verify(password, h)
        val plain = record.optString("password", "").trim()
        return plain.isNotEmpty() && plain == password
    }

    fun hasCredential(record: JSONObject): Boolean =
        isHash(record.optString("passwordHash", "")) || record.optString("password", "").trim().isNotEmpty()
}

/** الجلسة المحفوظة على الجهاز. */
data class Session(
    val uid: String,
    val role: String,
    val displayName: String,
    val storeName: String,
    val cloud: CloudCfg?, // سحابة المحل الخاصة إن وُجدت
)

object SessionStore {
    private const val P = "mufakir_session"
    fun save(ctx: Context, s: Session) {
        ctx.getSharedPreferences(P, 0).edit()
            .putString("uid", s.uid).putString("role", s.role)
            .putString("name", s.displayName).putString("store", s.storeName)
            .putString("curl", s.cloud?.url).putString("ckey", s.cloud?.key)
            .putBoolean("cdelta", s.cloud?.delta == true).apply()
    }
    fun load(ctx: Context): Session? {
        val sp = ctx.getSharedPreferences(P, 0)
        val uid = sp.getString("uid", null) ?: return null
        val url = sp.getString("curl", null)
        val key = sp.getString("ckey", null)
        return Session(
            uid, sp.getString("role", "client") ?: "client",
            sp.getString("name", "") ?: "", sp.getString("store", "") ?: "",
            if (url != null && key != null) CloudCfg(url, key, sp.getBoolean("cdelta", false)) else null,
        )
    }
    fun clear(ctx: Context) { ctx.getSharedPreferences(P, 0).edit().clear().apply() }
}

object Auth {
    private const val GENERIC = "اسم المستخدم أو كلمة المرور غير صحيحة."

    /** يطابق loginWithEmailOrUsername للزبائن والكاشيرات (دخول المدير يبقى في تطبيق الويب). */
    suspend fun login(identifier: String, password: String): Session {
        val id = identifier.trim().lowercase()
        val pass = password.trim()
        if (id.isEmpty() || pass.isEmpty()) throw CloudException("أدخل اسم المستخدم وكلمة المرور.")
        val main = CloudCfg.MAIN
        var user: JSONObject? = try {
            Cloud.getDoc(main, "users", "user_$id") ?: Cloud.getDoc(main, "users", id)
        } catch (e: Exception) { throw CloudException("تعذر الاتصال بالسحابة. تحقق من الإنترنت.") }
        if (user == null) {
            try {
                user = Cloud.findUser("username", id) ?: Cloud.findUser("phone", id) ?: Cloud.findUser("email", id)
            } catch (e: Exception) { throw CloudException("تعذر الاتصال بالسحابة. تحقق من الإنترنت.") }
        }
        if (user == null || user.optString("role") == "admin") throw CloudException(GENERIC)
        if (!Passwords.hasCredential(user)) throw CloudException("لا توجد كلمة مرور لهذا الحساب. راجع الإدارة.")
        if (!Passwords.check(user, pass)) throw CloudException(GENERIC)
        if (user.has("isActive") && !user.optBoolean("isActive", true)) throw CloudException("هذا الحساب معطّل من قبل الإدارة.")
        if (!user.optBoolean("isPermanent", false)) {
            val exp = user.optString("trialExpiresAt", "")
            if (exp.isNotEmpty()) {
                val ms = parseIso(exp)
                if (ms in 1 until System.currentTimeMillis()) throw CloudException("انتهت صلاحية هذا الحساب. راجع الإدارة لتجديد الاشتراك.")
            }
        }
        val cc = user.optJSONObject("cloud")
        val priv = if (cc != null && cc.optBoolean("enabled", false) && cc.optString("url").isNotEmpty() && cc.optString("anonKey").isNotEmpty())
            CloudCfg(cc.getString("url").trimEnd('/'), cc.getString("anonKey"), cc.optBoolean("delta", false)) else null
        if (user.optBoolean("requiresCloud", false) && priv == null)
            throw CloudException("لم تُربط لهذا الحساب سحابة خاصة بعد. راجع الإدارة.")
        val uid = user.optString("uid").ifEmpty { "user_$id" }
        return Session(uid, user.optString("role", "client"), user.optString("displayName", id), user.optString("storeName", ""), priv)
    }

    private fun parseIso(s: String): Long = try {
        val f = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US)
        f.timeZone = TimeZone.getTimeZone("UTC")
        f.parse(s.take(19))?.time ?: 0L
    } catch (e: Exception) { 0L }
}

/** ملخص بيانات المحل للشاشة الرئيسية. */
data class StoreSummary(
    val products: Int,
    val lowStock: Int,
    val customers: Int,
    val debtors: Int,
    val totalDebt: Double,
    val todayTotal: Double,
    val todayCount: Int,
    val recent: List<RecentInvoice>,
    val items: List<Prod> = emptyList(),
)

data class Prod(val id: String, val code: String, val extra: List<String>, val name: String, val category: String, val price: Double, val stock: Double, val cost: Double = 0.0,
    val wholesale: Double = 0.0, val superW: Double = 0.0, val special: Double = 0.0,
    val perCarton: Double = 0.0, val perDozen: Double = 0.0, val unit: String = "")

/** حقول المادة القابلة للتعديل (0 في الأسعار/الأعداد الاختيارية = غير مفعّل). */
data class ProdFields(
    val name: String, val code: String, val extra: List<String>, val category: String, val unit: String,
    val cost: Double, val price: Double, val wholesale: Double, val superW: Double, val special: Double,
    val perCarton: Double, val perDozen: Double, val stock: Double,
)

data class RecentInvoice(val title: String, val date: String, val total: Double, val cash: Boolean)

object StoreRepo {
    /** حفظ مادة: نقرأ وثيقة المتجر الحالية أولاً ثم نعدّل المادة فقط حتى لا نمسح تغييرات أجهزة أخرى. */
    private fun apply(o: JSONObject, f: ProdFields) {
        o.put("name", f.name.trim()).put("code", f.code.trim()).put("category", f.category.trim())
            .put("unit", f.unit.trim().ifEmpty { "قطعة" })
            .put("costPrice", f.cost).put("retailPrice", f.price)
            .put("wholesalePrice", if (f.wholesale > 0) f.wholesale else f.price)
            .put("stock", f.stock)
        o.put("extraCodes", JSONArray(f.extra))
        fun opt(k: String, v: Double) { if (v > 0) o.put(k, v) else o.remove(k) }
        opt("superWholesalePrice", f.superW); opt("specialPrice", f.special)
        opt("piecesPerCarton", f.perCarton); opt("piecesPerDozen", f.perDozen)
    }

    /** حفظ مادة: نقرأ البيانات الحالية أولاً ثم نعدّل المادة فقط حتى لا نمسح تغييرات أجهزة أخرى. */
    suspend fun saveProduct(s: Session, id: String?, f: ProdFields): String {
        if (f.name.isBlank()) throw CloudException("اكتب اسم المادة.")
        val cfg = s.cloud ?: CloudCfg.MAIN
        val newId = id ?: ("p_" + System.currentTimeMillis().toString(36) + (1000..9999).random())
        if (cfg.delta) {
            // سحابة بنظام التغييرات: كل مادة صف مستقل r_products
            val o = (if (id != null) Cloud.getDoc(cfg, "r_products", id) else null) ?: JSONObject().put("id", newId)
            apply(o, f)
            Cloud.upsertDoc(cfg, "r_products", newId, o)
            return newId
        }
        val docId = "store_${s.uid}"
        val doc = Cloud.getDoc(cfg, "stores", docId) ?: JSONObject()
        val arr = doc.optJSONArray("products") ?: JSONArray().also { doc.put("products", it) }
        var target: JSONObject? = null
        if (id != null) for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i)
            if (o != null && o.optString("id") == id) { target = o; break }
        }
        if (target == null) { target = JSONObject().put("id", newId); arr.put(target) }
        apply(target, f)
        Cloud.upsertDoc(cfg, "stores", docId, doc)
        return newId
    }

    suspend fun load(s: Session): StoreSummary {
        val cfg = s.cloud ?: CloudCfg.MAIN
        var prods = JSONArray()
        var custs = JSONArray()
        var invs = JSONArray()
        var fromRows = false
        if (cfg.delta) {
            prods = Cloud.getRows(cfg, "r_products")
            custs = Cloud.getRows(cfg, "r_customers")
            invs = Cloud.getRows(cfg, "r_invoices")
            fromRows = prods.length() + custs.length() + invs.length() > 0
        }
        if (!fromRows) { // قبل ترحيل المحل لنظام التغييرات، أو سحابة عادية: الوثيقة الكاملة
            val doc = Cloud.getDoc(cfg, "stores", "store_${s.uid}") ?: JSONObject()
            prods = doc.optJSONArray("products") ?: JSONArray()
            custs = doc.optJSONArray("customers") ?: JSONArray()
            invs = doc.optJSONArray("invoices") ?: JSONArray()
        }
        val items = ArrayList<Prod>()
        var low = 0
        for (i in 0 until prods.length()) {
            val p = prods.optJSONObject(i) ?: continue
            val st = p.optDouble("stock", 0.0)
            if (st <= 0.0) low++
            val ex = p.optJSONArray("extraCodes")
            val extra = ArrayList<String>()
            if (ex != null) for (k in 0 until ex.length()) ex.optString(k).takeIf { it.isNotEmpty() }?.let { extra.add(it) }
            items.add(Prod(p.optString("id"), p.optString("code"), extra, p.optString("name"), p.optString("category"), p.optDouble("retailPrice", 0.0), st, p.optDouble("costPrice", 0.0),
                p.optDouble("wholesalePrice", 0.0), p.optDouble("superWholesalePrice", 0.0), p.optDouble("specialPrice", 0.0),
                p.optDouble("piecesPerCarton", 0.0), p.optDouble("piecesPerDozen", 0.0), p.optString("unit", "")))
        }
        var debtors = 0
        var debt = 0.0
        for (i in 0 until custs.length()) {
            val c = custs.optJSONObject(i) ?: continue
            val d = c.optDouble("totalDebt", 0.0)
            if (d > 0) { debtors++; debt += d }
        }
        val dayFmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        dayFmt.timeZone = TimeZone.getTimeZone("Asia/Baghdad")
        val today = dayFmt.format(Date())
        var tTotal = 0.0
        var tCount = 0
        val recent = ArrayList<Pair<String, RecentInvoice>>()
        for (i in 0 until invs.length()) {
            val v = invs.optJSONObject(i) ?: continue
            val status = v.optString("status", "")
            if (status == "cancelled" || status == "canceled" || status == "deleted") continue
            val d = v.optString("date", "")
            val total = v.optDouble("total", 0.0)
            val key = v.optString("createdAt", d).ifEmpty { d }
            // اليوم بتوقيت بغداد: نقارن بداية التاريخ كما في الوثيقة
            if (d.startsWith(today)) { tTotal += total; tCount++ }
            val cash = v.optDouble("remainingAmount", 0.0) <= 0.0
            val name = v.optString("customerName", "")
            val no = v.optString("invoiceNumber", "")
            val title = "قائمة #$no" + if (!cash && name.isNotEmpty()) " · $name" else ""
            recent.add(key to RecentInvoice(title, d.take(16).replace('T', ' '), total, cash))
        }
        recent.sortByDescending { it.first }
        return StoreSummary(prods.length(), low, custs.length(), debtors, debt, tTotal, tCount, recent.take(5).map { it.second }, items)
    }
}
