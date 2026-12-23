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
            c.connectTimeout = 30000
            c.readTimeout = 90000
            c.setRequestProperty("apikey", cfg.key)
            c.setRequestProperty("Authorization", "Bearer " + ShopTokens.bearer(cfg))
            c.setRequestProperty("Accept", "application/json")
            val code = c.responseCode
            val body = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) throw CloudException("HTTP $code")
            return body
        } finally {
            c.disconnect()
        }
    }

    /** وثائق مجموعة يبدأ معرّفها ببادئة (للجلسات). */
    suspend fun listByPrefix(cfg: CloudCfg, collection: String, prefix: String): List<JSONObject> = withContext(Dispatchers.IO) {
        val body = get(cfg, "documents?collection=eq.${enc(collection)}&id=like.${enc(prefix + "*")}&select=data")
        val arr = JSONArray(body)
        (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optJSONObject("data") }
    }

    /** حذف وثيقة. */
    /** حذف صفوف مجموعة معرّفاتها أصغر من قيمة (للقيود القديمة: المعرّف يبدأ بتاريخ ISO). */
    suspend fun deleteWhere(cfg: CloudCfg, collection: String, idLessThan: String) = withContext(Dispatchers.IO) {
        val c = URL(cfg.url + "/rest/v1/documents?collection=eq.${enc(collection)}&id=lt.${enc(idLessThan)}").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "DELETE"; c.connectTimeout = 15000; c.readTimeout = 30000
            c.setRequestProperty("apikey", cfg.key); c.setRequestProperty("Authorization", "Bearer " + ShopTokens.bearer(cfg))
            val code = c.responseCode
            if (code !in 200..299) throw CloudException("HTTP $code")
        } finally { c.disconnect() }
    }

    suspend fun deleteDoc(cfg: CloudCfg, collection: String, id: String) = withContext(Dispatchers.IO) {
        val c = URL(cfg.url + "/rest/v1/documents?collection=eq.${enc(collection)}&id=eq.${enc(id)}").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "DELETE"
            c.connectTimeout = 30000
            c.readTimeout = 90000
            c.setRequestProperty("apikey", cfg.key)
            c.setRequestProperty("Authorization", "Bearer " + ShopTokens.bearer(cfg))
            val code = c.responseCode
            if (code !in 200..299) throw CloudException("HTTP $code")
        } finally { c.disconnect() }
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

    /** تغييرات نظام r_* بعد المؤشر seq (الخادم يرقّمها بالتسلسل): كل صف (collection, id, data, seq) بصفحات من 1000. */
    suspend fun getChangesSince(cfg: CloudCfg, cursor: Long): JSONArray = withContext(Dispatchers.IO) {
        val out = JSONArray(); var cur = cursor
        while (true) {
            val arr = JSONArray(get(cfg, "documents?collection=in.(r_products,r_customers,r_invoices,r_payments,r_shifts)&seq=gt.$cur&select=collection,id,data,seq&order=seq.asc&limit=1000"))
            for (i in 0 until arr.length()) out.put(arr.getJSONObject(i))
            if (arr.length() < 1000) break
            cur = arr.getJSONObject(arr.length() - 1).optLong("seq", cur)
        }
        out
    }

    /** استدعاء دالة RPC في Supabase ويرجع نص الرد. */
    suspend fun rpc(cfg: CloudCfg, fn: String, body: JSONObject): String = withContext(Dispatchers.IO) {
        val c = URL(cfg.url + "/rest/v1/rpc/" + fn).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"; c.connectTimeout = 15000; c.readTimeout = 30000; c.doOutput = true
            c.setRequestProperty("apikey", cfg.key); c.setRequestProperty("Authorization", "Bearer " + ShopTokens.bearer(cfg))
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            val t = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) throw CloudException("HTTP $code")
            t
        } finally { c.disconnect() }
    }

    /** POST يرجع (رمز الحالة، نص الرد). */
    suspend fun postJsonText(url: String, apikey: String, body: JSONObject): Pair<Int, String> = withContext(Dispatchers.IO) {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"; c.connectTimeout = 15000; c.readTimeout = 60000; c.doOutput = true
            c.setRequestProperty("apikey", apikey); c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            code to ((if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "")
        } finally { c.disconnect() }
    }

    suspend fun postJson(url: String, apikey: String, body: JSONObject) = withContext(Dispatchers.IO) {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"; c.connectTimeout = 15000; c.readTimeout = 30000; c.doOutput = true
            c.setRequestProperty("apikey", apikey); c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            c.responseCode
        } finally { c.disconnect() }
    }

    suspend fun hasAny(cfg: CloudCfg, collection: String): Boolean = withContext(Dispatchers.IO) {
        JSONArray(get(cfg, "documents?collection=eq.${enc(collection)}&select=id&limit=1")).length() > 0
    }

    /** أرقام القوائم التي تبدأ ببادئة معينة (لحساب التسلسل التالي في نظام التغييرات). */
    suspend fun invoiceNumbers(cfg: CloudCfg, prefix: String): List<String> = withContext(Dispatchers.IO) {
        val arr = JSONArray(get(cfg, "documents?collection=eq.r_invoices&data->>invoiceNumber=like.${enc(prefix + "*")}&select=n:data->>invoiceNumber&limit=5000"))
        (0 until arr.length()).map { arr.getJSONObject(it).optString("n") }
    }

    /** كتابة وثيقة (إنشاء أو استبدال) في جدول documents. */
    suspend fun upsertDoc(cfg: CloudCfg, collection: String, id: String, data: JSONObject) = withContext(Dispatchers.IO) {
        val c = URL(cfg.url + "/rest/v1/documents?on_conflict=collection,id").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 30000
            c.readTimeout = 90000
            c.doOutput = true
            c.setRequestProperty("apikey", cfg.key)
            c.setRequestProperty("Authorization", "Bearer " + ShopTokens.bearer(cfg))
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal")
            val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())
            val row = JSONObject().put("collection", collection).put("id", id).put("data", data).put("updated_at", iso)
            c.outputStream.use { it.write(row.toString().toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            if (code !in 200..299) {
                val err = try { c.errorStream?.bufferedReader()?.use { it.readText() } } catch (e: Exception) { null } ?: ""
                throw CloudException(if (err.contains("DEVICE_LIMIT")) "HTTP $code $err" else "HTTP $code")
            }
        } finally { c.disconnect() }
    }

    /** قراءة حساب المستخدم الحالي من الخادم (account-status) بإثبات الهوية بتجزئة كلمة المرور؛ يرجع للقراءة المباشرة القديمة مؤقتاً. */
    suspend fun getOwnAccount(uid: String, pwHash: String): JSONObject? {
        if (pwHash.isNotEmpty()) {
            try {
                val (code, txt) = postJsonText(CloudCfg.MAIN.url + "/functions/v1/account-status", CloudCfg.MAIN.key,
                    JSONObject().put("action", "own").put("uid", uid).put("passwordHash", pwHash))
                if (code in 200..299) {
                    val j = JSONObject(txt)
                    if (j.optBoolean("ok")) j.optJSONObject("record")?.let { return it }
                }
            } catch (e: Exception) { /* المسار القديم */ }
        }
        return getDoc(CloudCfg.MAIN, "users", uid)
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
    val tgOk: Boolean = true, // ميزة التليجرام غير موقوفة من الإدارة
    val shiftsOn: Boolean = true, // ميزة الشفتات غير موقوفة من الإدارة
    val plusOk: Boolean = false, // قارئ الأسعار المتقدم (الحجوزات) مفعّل من الإدارة
    val off: Set<String> = emptySet(), // ميزات موقوفة الآن (من الإدارة أو لانتهاء مدتها) — تُحسب ولا تُحفظ
    val pwHash: String = "", // تجزئة كلمة المرور: تُثبت هوية الجهاز عند قراءة الحساب من الخادم (account-status)
)

object SessionStore {
    private const val P = "mufakir_session"
    fun save(ctx: Context, s: Session) {
        ShopTokens.setOwner(s)
        ctx.getSharedPreferences(P, 0).edit()
            .putString("uid", s.uid).putString("role", s.role)
            .putString("name", s.displayName).putString("store", s.storeName)
            .putString("curl", s.cloud?.url).putString("ckey", s.cloud?.key)
            .putBoolean("cdelta", s.cloud?.delta == true).putBoolean("tgok", s.tgOk).putBoolean("shon", s.shiftsOn).putBoolean("plus", s.plusOk)
            .putString("pwh", s.pwHash).apply()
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
            sp.getBoolean("tgok", true),
            sp.getBoolean("shon", true),
            sp.getBoolean("plus", false),
            pwHash = sp.getString("pwh", "") ?: "",
        ).also { ShopTokens.setOwner(it) }
    }
    fun clear(ctx: Context) { ShopTokens.setOwner(null); ctx.getSharedPreferences(P, 0).edit().clear().apply() }
}

object Auth {
    private const val GENERIC = "اسم المستخدم أو كلمة المرور غير صحيحة."

    /** يطابق loginWithEmailOrUsername للزبائن والكاشيرات (دخول المدير يبقى في تطبيق الويب). */
    suspend fun login(identifier: String, password: String): Session {
        val id = identifier.trim().lowercase()
        val pass = password.trim()
        if (id.isEmpty() || pass.isEmpty()) throw CloudException("أدخل اسم المستخدم وكلمة المرور.")
        val main = CloudCfg.MAIN
        // التحقق من جهة الخادم (account-login): لا تُجلب بيانات الحساب إلا بعد صحة كلمة المرور
        var serverOk = false
        var user: JSONObject? = null
        try {
            val (code, txt) = Cloud.postJsonText(main.url + "/functions/v1/account-login", main.key,
                JSONObject().put("identifier", id).put("password", pass))
            val j = try { JSONObject(txt) } catch (e: Exception) { JSONObject() }
            when {
                code in 200..299 && j.optBoolean("ok") && j.optJSONObject("record") != null -> { user = j.getJSONObject("record"); serverOk = true }
                code == 403 && j.optString("error") == "invalid" -> throw CloudException(GENERIC)
                code == 400 && j.optString("error") == "invalid" -> throw CloudException(GENERIC)
                code == 429 -> throw CloudException(j.optString("message", "محاولات خاطئة كثيرة. حاول لاحقاً."))
                code == 400 && j.optString("error") == "no_credential" -> throw CloudException(j.optString("message", "لا توجد كلمة مرور لهذا الحساب. راجع الإدارة."))
            }
        } catch (e: CloudException) { throw e } catch (e: Exception) { /* الدالة غير متاحة: المسار القديم مؤقتاً */ }
        if (!serverOk) user = try {
            Cloud.getDoc(main, "users", "user_$id") ?: Cloud.getDoc(main, "users", id)
        } catch (e: Exception) { throw CloudException("تعذر الاتصال بالسحابة. تحقق من الإنترنت.") }
        if (user == null) {
            try {
                user = Cloud.findUser("username", id) ?: Cloud.findUser("phone", id) ?: Cloud.findUser("email", id)
            } catch (e: Exception) { throw CloudException("تعذر الاتصال بالسحابة. تحقق من الإنترنت.") }
        }
        if (user == null || user.optString("role") == "admin") throw CloudException(GENERIC)
        if (!serverOk) {
            if (!Passwords.hasCredential(user)) throw CloudException("لا توجد كلمة مرور لهذا الحساب. راجع الإدارة.")
            if (!Passwords.check(user, pass)) throw CloudException(GENERIC)
        }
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
        return Session(uid, user.optString("role", "client"), user.optString("displayName", id), user.optString("storeName", ""), priv, user.optBoolean("enableTelegram", true), user.optBoolean("enableShifts", true), user.optBoolean("enableCheckerPlus", false), pwHash = user.optString("passwordHash", ""))
    }

    internal fun parseIso(s: String): Long = try {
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
    val customersList: List<Cust> = emptyList(),
    val invoicesList: List<Inv> = emptyList(),
    val paymentsList: List<Pay> = emptyList(),
    val debtEntries: List<DebtEntry> = emptyList(),
    val shiftsList: List<ShiftInfo> = emptyList(),
    val presets: List<Preset> = emptyList(),
    val expenses: List<Exp> = emptyList(),
    val incomes: List<Income> = emptyList(),
    val checkerPlus: Boolean = false,
    val reps: List<Pair<String, String>> = emptyList(),
    val companies: List<Pair<String, String>> = emptyList(),
    val storeTitle: String = "",
    val settingsRaw: JSONObject = JSONObject(),
    val offline: Boolean = false,
    val cachedAt: String = "",
)

data class Inv(
    val id: String, val number: String, val date: String, val customerId: String, val customerName: String,
    val credit: Boolean, val total: Double, val paid: Double, val remaining: Double, val discount: Double, val lines: List<String>,
    val status: String = "", val items: List<InvItem> = emptyList(), val returned: Double = 0.0, val debtBefore: Double = 0.0, val debtAfter: Double = 0.0,
    val profit: Double = 0.0, val shiftId: String = "", val iso: String = "",
    val repId: String = "", val repCommission: Double = 0.0, val seal: String = "", val repName: String = "",
    val due: String = "", val debtApplied: Boolean = true,
)

data class InvItem(val idx: Int, val productId: String, val name: String, val qty: Double, val returned: Double, val unitPrice: Double, val cost: Double = 0.0, val disc: Double = 0.0, val gift: Boolean = false, val hidden: Boolean = false, val serials: List<String> = emptyList(),
    val unitType: String = "", val ppc: Double = 0.0, val packLabel: String = "") {
    /** عدد القطع في الكرتون لهذا السطر (0 = لا كرتون) */
    val cap: Int get() = if (ppc >= 2.0) ppc.toInt() else 0
    /** تقسيم كمية السطر إلى كراتين وقطع */
    fun split(q: Double): Pair<Long, Long> { val c = cap; if (c == 0) return 0L to Math.round(q); val pcs = if (unitType == "carton") Math.round(q * c) else Math.round(q); return (pcs / c) to (pcs % c) }
    /** دمج كراتين وقطع إلى كمية بوحدة السطر */
    fun join(c: Long, pc: Long): Double { val n = Math.max(0L, c) * cap + Math.max(0L, pc); return if (unitType == "carton") n.toDouble() / cap else n.toDouble() }
    fun fmt(q: Double): String { if (cap == 0) return if (q % 1.0 == 0.0) q.toLong().toString() else q.toString(); val (c, pc) = split(q); return if (c > 0 && pc > 0) "$c كرتون و $pc قطعة" else if (c > 0) "$c كرتون" else "$pc قطعة" }
}

/** أقرب تاريخ انتهاء للمادة (من تاريخها أو من دفعاتها)، وفارغ إن لم يوجد. */
fun nearestExpiry(p: JSONObject): String {
    val c = ArrayList<String>()
    p.optString("expiryDate").takeIf { it.length >= 10 }?.let { c.add(it.take(10)) }
    val b = p.optJSONArray("expiryBatches")
    if (b != null) for (i in 0 until b.length()) { val o = b.optJSONObject(i) ?: continue; if (o.optDouble("qty", 0.0) > 0) o.optString("expiryDate").takeIf { it.length >= 10 }?.let { x -> c.add(x.take(10)) } }
    return c.minOrNull() ?: ""
}

/** إعدادات عامة يضبطها الشاشة الرئيسية من إعدادات المتجر (تقرأها شاشات المواد). */
object AppFlags {
    @Volatile var expiryOn: Boolean = false
    @Volatile var expiryWarnDays: Int = 30
    @Volatile var usdOn: Boolean = false
    @Volatile var usdRate: Double = 0.0
    @Volatile var invoices: List<Inv> = emptyList()
}

/** الأرقام التسلسلية المتاحة لمادة (قائمة نصوص). */
fun serialsOf(p: JSONObject): List<String> {
    val a = p.optJSONArray("serials") ?: return emptyList()
    return (0 until a.length()).map { a.optString(it) }.filter { it.isNotEmpty() }
}
data class Exp(val date: String, val category: String, val amount: Double, val id: String = "", val desc: String = "", val shiftNo: Int = 0)
data class Income(val date: String, val amount: Double, val profit: Double, val id: String = "", val category: String = "", val desc: String = "")
data class Pay(val id: String, val customerId: String, val amount: Double, val date: String, val notes: String, val receipt: String, val voided: Boolean, val alloc: Boolean, val employee: String = "")
data class DebtEntry(val id: String, val customerId: String, val amount: Double, val date: String, val notes: String, val receipt: String, val employee: String = "")

data class Cust(val id: String, val name: String, val phone: String, val debt: Double, val created: String = "", val points: Double = 0.0)

data class CartLine(val p: Prod, val qty: Double, val priceType: String, val unitPrice: Double)

data class Prod(val id: String, val code: String, val extra: List<String>, val name: String, val category: String, val price: Double, val stock: Double, val cost: Double = 0.0,
    val wholesale: Double = 0.0, val superW: Double = 0.0, val special: Double = 0.0,
    val perCarton: Double = 0.0, val perDozen: Double = 0.0, val unit: String = "",
    val trackSerials: Boolean = false, val serials: List<String> = emptyList(),
    val expiry: String = "", val usdOn: Boolean = false, val usdCost: Double = 0.0, val usdRetail: Double = 0.0, val usdWholesale: Double = 0.0,
    val purchaseLog: String = "")

/** حقول المادة القابلة للتعديل (0 في الأسعار/الأعداد الاختيارية = غير مفعّل). */
data class ProdFields(
    val name: String, val code: String, val extra: List<String>, val category: String, val unit: String,
    val cost: Double, val price: Double, val wholesale: Double, val superW: Double, val special: Double,
    val perCarton: Double, val perDozen: Double, val stock: Double,
    val trackSerials: Boolean = false, val serials: List<String>? = null,
    /** null = لا يُلمس؛ نص فارغ = حذف التاريخ. */
    val expiry: String? = null,
    /** أسعار الدولار [شراء، مفرد، جملة]؛ null = لا تُلمس، و usdOff = إلغاء التسعير بالدولار. */
    val usd: List<Double>? = null, val usdOff: Boolean = false,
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
        if (f.trackSerials) o.put("trackSerials", true) else o.remove("trackSerials")
        if (f.serials != null) { if (f.serials.isNotEmpty()) o.put("serials", JSONArray(f.serials)) else o.remove("serials") }
        f.expiry?.let { e -> if (e.isNotBlank()) o.put("expiryDate", e.trim()) else o.remove("expiryDate") }
        if (f.usd != null && f.usd.size >= 3) o.put("priceCurrency", "USD").put("usdPrices", JSONObject().put("cost", f.usd[0]).put("retail", f.usd[1]).put("wholesale", f.usd[2]))
        else if (f.usdOff) { o.remove("priceCurrency"); o.remove("usdPrices") }
    }

    /** حفظ مادة: نقرأ البيانات الحالية أولاً ثم نعدّل المادة فقط حتى لا نمسح تغييرات أجهزة أخرى. */
    suspend fun saveProduct(s: Session, id: String?, f: ProdFields): String {
        if (f.name.isBlank()) throw CloudException("اكتب اسم المادة.")
        val cfg = s.cloud ?: CloudCfg.MAIN
        val newId = id ?: ("p_" + System.currentTimeMillis().toString(36) + (1000..9999).random())
        if (cfg.delta) {
            // سحابة بنظام التغييرات: كل مادة صف مستقل r_products
            val o = (if (id != null) Cloud.getDoc(cfg, "r_products", id) else null) ?: JSONObject().put("id", newId)
            val before = priceSig(o); val bSt = o.optDouble("stock", 0.0); val bCost = o.optDouble("costPrice", 0.0); val bRet = o.optDouble("retailPrice", 0.0)
            apply(o, f)
            logChange(o, bSt, bCost, bRet, id == null)
            if (id != null) auditPrices(s, o, before)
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
        val isNew = target == null
        if (target == null) { target = JSONObject().put("id", newId); arr.put(target) }
        val before = priceSig(target); val bSt = target.optDouble("stock", 0.0); val bCost = target.optDouble("costPrice", 0.0); val bRet = target.optDouble("retailPrice", 0.0)
        apply(target, f)
        logChange(target, bSt, bCost, bRet, isNew)
        if (!isNew) auditPrices(s, target, before)
        Cloud.upsertDoc(cfg, "stores", docId, doc)
        return newId
    }

    /** سجل حركة المادة (مثل ويندوز): تغيّر المخزون = إضافة/تنقيص، وتغيّر السعر بلا كمية = حركة سعر بكمية صفر. */
    private fun logChange(o: JSONObject, beforeStock: Double, beforeCost: Double, beforeRetail: Double, isNew: Boolean, note: String = "تعديل المادة") {
        val st = o.optDouble("stock", 0.0); val cost = o.optDouble("costPrice", 0.0); val retail = o.optDouble("retailPrice", 0.0)
        val diff = st - beforeStock
        val costCh = !isNew && cost != beforeCost; val retCh = !isNew && retail != beforeRetail
        val e = JSONObject().put("id", "sl_" + System.currentTimeMillis() + "_" + (1000..9999).random()).put("date", isoNow())
        if (isNew) { if (st <= 0) return; e.put("qty", st).put("type", "purchase").put("note", "رصيد أولي").put("costPrice", cost) }
        else if (diff != 0.0) { e.put("qty", Math.abs(diff)).put("type", if (diff > 0) "purchase" else "adjust").put("note", note).put("costPrice", cost); if (costCh) e.put("prevCostPrice", beforeCost) }
        else if (costCh || retCh) {
            e.put("qty", 0).put("type", "price").put("note", if (costCh && retCh) "تغيير سعر التكلفة والبيع" else if (costCh) "تغيير سعر التكلفة" else "تغيير سعر البيع").put("costPrice", cost)
            if (costCh) e.put("prevCostPrice", beforeCost)
            if (retCh) e.put("salePrice", retail).put("prevSalePrice", beforeRetail)
        } else return
        val old = o.optJSONArray("purchaseLog") ?: JSONArray()
        val out = JSONArray(); val start = Math.max(0, old.length() - 499)
        for (i in start until old.length()) out.put(old.get(i))
        out.put(e); o.put("purchaseLog", out)
    }

    private fun priceSig(o: JSONObject) = listOf("costPrice", "retailPrice", "wholesalePrice", "superWholesalePrice", "specialPrice").map { o.optDouble(it, 0.0) }
    private fun auditPrices(s: Session, o: JSONObject, before: List<Double>) {
        val names = listOf("التكلفة", "المفرد", "الجملة", "جملة الجملة", "الخاص")
        val after = priceSig(o)
        val ch = names.indices.filter { Math.abs(before[it] - after[it]) > 0.0001 }.map { names[it] + " " + before[it].toLong() + "←" + after[it].toLong() }
        if (ch.isNotEmpty()) Audit.log(s, "تغيير أسعار مادة", o.optString("name") + " · " + ch.joinToString(" | "))
    }

    private suspend fun guardDelta(cfg: CloudCfg) {
        if (cfg.delta && !Cloud.hasAny(cfg, "r_products") && !Cloud.hasAny(cfg, "r_meta"))
            throw CloudException("هذا المتجر لم يُرحَّل بعد لنظام التغييرات. افتح تطبيق الويب مرة واحدة ثم أعد المحاولة.")
    }

    /** إضافة زبون جديد. */
    suspend fun addCustomer(s: Session, name: String, phone: String): String {
        if (name.isBlank()) throw CloudException("اكتب اسم الزبون.")
        val cfg = s.cloud ?: CloudCfg.MAIN
        guardDelta(cfg)
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())
        val id = "cust_" + System.currentTimeMillis().toString(36) + (1000..9999).random()
        val c = JSONObject().put("id", id).put("name", name.trim()).put("phone", phone.trim()).put("address", "")
            .put("totalDebt", 0).put("notes", "").put("createdAt", iso).put("updatedAt", iso)
        if (cfg.delta) Cloud.upsertDoc(cfg, "r_customers", id, c)
        else {
            val docId = "store_${s.uid}"
            val doc = Cloud.getDoc(cfg, "stores", docId) ?: JSONObject()
            val arr = doc.optJSONArray("customers") ?: JSONArray().also { doc.put("customers", it) }
            arr.put(c)
            Cloud.upsertDoc(cfg, "stores", docId, doc)
        }
        return id
    }

    /** تسجيل دفعة من زبون: تخفيض دينه + سند قبض بنفس صيغة تطبيق الويب. */
    suspend fun recordPayment(s: Session, customer: Cust, amount: Double, notes: String): String {
        if (!(amount > 0)) throw CloudException("أدخل مبلغاً صحيحاً.")
        val cfg = s.cloud ?: CloudCfg.MAIN
        guardDelta(cfg)
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())
        val ts = System.currentTimeMillis()
        val rec = "REC-$ts"
        val pay = JSONObject().put("id", "pay_$ts").put("customerId", customer.id).put("customerName", customer.name)
            .put("amount", amount).put("date", iso).put("notes", notes.trim()).put("receiptNumber", rec)
        val docId = "store_${s.uid}"
        if (cfg.delta) {
            val c = Cloud.getDoc(cfg, "r_customers", customer.id) ?: throw CloudException("الزبون لم يعد موجوداً.")
            c.put("totalDebt", c.optDouble("totalDebt", 0.0) - amount).put("updatedAt", iso)
            Cloud.upsertDoc(cfg, "r_payments", "pay_$ts", pay)
            Cloud.upsertDoc(cfg, "r_customers", customer.id, c)
        } else {
            val doc = Cloud.getDoc(cfg, "stores", docId) ?: JSONObject()
            val carr = doc.optJSONArray("customers") ?: JSONArray().also { doc.put("customers", it) }
            var found = false
            for (i in 0 until carr.length()) {
                val c = carr.optJSONObject(i) ?: continue
                if (c.optString("id") == customer.id) { c.put("totalDebt", c.optDouble("totalDebt", 0.0) - amount).put("updatedAt", iso); found = true; break }
            }
            if (!found) throw CloudException("الزبون لم يعد موجوداً.")
            val old = doc.optJSONArray("payments") ?: JSONArray()
            val na = JSONArray(); na.put(pay)
            for (i in 0 until old.length()) na.put(old.get(i))
            doc.put("payments", na)
            Cloud.upsertDoc(cfg, "stores", docId, doc)
        }
        return rec
    }

    internal fun sha256Hex(x: String): String =
        java.security.MessageDigest.getInstance("SHA-256").digest(x.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

    private fun round3(v: Double) = Math.round(v * 1000) / 1000.0

    /**
     * إتمام بيع: ينشئ القائمة بنفس حقول تطبيق الويب (رقم المتجر والبصمة)، ويخصم المخزون، ويحدّث دين الزبون.
     * نقرأ البيانات الحالية قبل الكتابة، ونكتب العناصر المتأثرة فقط في نظام التغييرات.
     * لا يربط القائمة بشفت (الشفتات في مرحلة لاحقة) ولا يرسل إشعارات تليجرام.
     */
    suspend fun checkout(
        s: Session, lines: List<CartLine>, credit: Boolean, customer: Cust?, customerName: String,
        discount: Double, paid: Double, shiftId: String? = null, repId: String? = null,
        serials: Map<String, List<String>> = emptyMap(), loyaltyUse: Double = 0.0,
    ): String {
        if (lines.isEmpty()) throw CloudException("السلة فارغة.")
        val cfg = s.cloud ?: CloudCfg.MAIN
        val delta = cfg.delta
        if (delta && !Cloud.hasAny(cfg, "r_products") && !Cloud.hasAny(cfg, "r_meta"))
            throw CloudException("هذا المتجر لم يُرحَّل بعد لنظام التغييرات. افتح تطبيق الويب مرة واحدة ثم أعد المحاولة.")
        val docId = "store_${s.uid}"
        var doc = JSONObject()
        var prodsArr = JSONArray()
        var custArr = JSONArray()
        var invArr = JSONArray()
        var settings: JSONObject
        if (!delta) {
            doc = Cloud.getDoc(cfg, "stores", docId) ?: JSONObject()
            prodsArr = doc.optJSONArray("products") ?: JSONArray().also { doc.put("products", it) }
            custArr = doc.optJSONArray("customers") ?: JSONArray().also { doc.put("customers", it) }
            invArr = doc.optJSONArray("invoices") ?: JSONArray().also { doc.put("invoices", it) }
            settings = doc.optJSONObject("settings") ?: JSONObject().also { doc.put("settings", it) }
        } else {
            settings = Cloud.getDoc(cfg, "r_meta", "settings")?.optJSONObject("v") ?: throw IllegalStateException("تعذّر قراءة إعدادات المحل. تأكد من الاتصال وحاول مرة أخرى.")
        }
        var secret = settings.optString("invoiceSecret", "")
        var secretNew = false
        if (secret.isEmpty()) {
            val b = ByteArray(24); java.security.SecureRandom().nextBytes(b)
            secret = b.joinToString("") { "%02x".format(it) }
            settings.put("invoiceSecret", secret); secretNew = true
        }
        val now = Date()
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(now)
        // المنتجات الحالية (طازجة) للخصم من المخزون
        val prodObjs = HashMap<String, JSONObject>()
        for (l in lines) {
            val id = l.p.id
            if (prodObjs.containsKey(id)) continue
            val o: JSONObject? = if (delta) Cloud.getDoc(cfg, "r_products", id) else {
                var f: JSONObject? = null
                for (i in 0 until prodsArr.length()) { val x = prodsArr.optJSONObject(i); if (x != null && x.optString("id") == id) { f = x; break } }
                f
            }
            if (o == null) throw CloudException("المادة «${l.p.name}» لم تعد موجودة. حدّث القائمة.")
            prodObjs[id] = o
        }
        // سطور السلة ثم العروض الفعّالة (نفس applyPromotions في الويب)
        val rawLines = lines.map { l ->
            val o = prodObjs[l.p.id]!!
            JSONObject().put("productId", l.p.id).put("productName", l.p.name).put("name", l.p.name)
                .put("code", o.optString("code", "")).put("unit", o.optString("unit", "قطعة")).put("priceType", l.priceType)
                .put("unitType", "piece").put("costPrice", o.optDouble("costPrice", 0.0)).put("unitPrice", l.unitPrice).put("quantity", l.qty)
                .put("total", l.unitPrice * l.qty)
        }
        val promos = settings.optJSONArray("promotions")
        // مواد الهدايا (عرض من مادة أخرى) تُقرأ أيضاً لخصمها من المخزن
        if (promos != null) for (i in 0 until promos.length()) {
            val p = promos.optJSONObject(i) ?: continue
            val rid = p.optString("rewardProductId")
            if (p.optString("kind") != "bonus_other" || rid.isEmpty() || prodObjs.containsKey(rid) || promoStatus(p) != "running") continue
            val o: JSONObject? = if (delta) Cloud.getDoc(cfg, "r_products", rid) else {
                var f: JSONObject? = null
                for (k in 0 until prodsArr.length()) { val x = prodsArr.optJSONObject(k); if (x != null && x.optString("id") == rid) { f = x; break } }
                f
            }
            if (o != null) prodObjs[rid] = o
        }
        val pr = Promo.apply(rawLines, promos, { id -> prodObjs[id] }, settings)
        val giftCostCounted = settings.optBoolean("giftCostCounted", true)
        val items = JSONArray()
        var subtotal = 0.0
        var totalCost = 0.0
        val serialUsed = HashSet<String>()
        for (it in pr.items) {
            val sl = serials[it.optString("productId")]
            if (sl != null && sl.isNotEmpty() && !it.optBoolean("isGift", false) && serialUsed.add(it.optString("productId"))) it.put("serials", JSONArray(sl))
            val cost = if (it.optBoolean("isGift", false) && !giftCostCounted) 0.0 else it.optDouble("costPrice", 0.0)
            val lineNet = Math.max(0.0, it.optDouble("unitPrice", 0.0) * it.optDouble("quantity", 0.0) - it.optDouble("discount", 0.0))
            subtotal += lineNet
            totalCost += cost * it.optDouble("quantity", 0.0)
            it.put("costPrice", cost).put("subtotal", lineNet)
            items.put(it)
        }
        val disc = Math.max(0.0, discount)
        val total = Math.max(0.0, subtotal - disc)
        // الزبون المسجل: الدين السابق ثم إضافة الباقي (يُقرأ هنا لأن نقاط الولاء تحتاج رصيده)
        var custObj: JSONObject? = null
        var prevDebt = 0.0
        if (customer != null) {
            custObj = if (delta) Cloud.getDoc(cfg, "r_customers", customer.id) else {
                var f: JSONObject? = null
                for (i in 0 until custArr.length()) { val x = custArr.optJSONObject(i); if (x != null && x.optString("id") == customer.id) { f = x; break } }
                f
            }
            prevDebt = custObj?.optDouble("totalDebt", 0.0) ?: 0.0
        }
        // نقاط الولاء: تُصرف من رصيد الزبون المسجل ولا تتجاوز قيمة القائمة (نفس createInvoice في الويب)
        val loy = Loyalty.of(settings)
        var loyPts = 0.0; var loyAmt = 0.0
        val pv = Loyalty.pointValue(loy, settings.optDouble("usdRate", 0.0))
        if (loy.optBoolean("enabled", false) && custObj != null && loyaltyUse > 0 && pv > 0) {
            loyPts = Math.min(Math.min(loyaltyUse, custObj.optDouble("loyaltyPoints", 0.0)), total / pv)
            loyPts = Math.floor(loyPts * 1e6) / 1e6
            loyAmt = Math.min(total, Math.round(loyPts * pv * 1000) / 1000.0)
        }
        val paidAmt = if (!credit) total else Math.min(Math.max(0.0, paid) + loyAmt, total)
        val remaining = Math.max(0.0, total - paidAmt)
        val status = if (remaining == 0.0) "paid" else if (paidAmt > 0) "partial" else "unpaid"
        // رقم القائمة: INV-<رمز المتجر>-<السنة>-<تسلسل>
        val code = sha256Hex("store|$secret").substring(0, 6).uppercase()
        val year = SimpleDateFormat("yyyy", Locale.US).format(now)
        val prefix = "INV-$code-$year-"
        val nums: List<String> = if (delta) Cloud.invoiceNumbers(cfg, prefix)
            else (0 until invArr.length()).map { invArr.optJSONObject(it)?.optString("invoiceNumber", "") ?: "" }
        val lastSeq = nums.filter { it.startsWith(prefix) }.mapNotNull { it.substring(prefix.length).toIntOrNull() }.maxOrNull() ?: 0
        val number = prefix + (lastSeq + 1).toString().padStart(4, '0')
        val name = customerName.ifBlank { customer?.name ?: (if (credit) "عميل غير مسجل" else "زبون نقدي مباشر") }
        val h = sha256Hex(listOf(secret, number, Math.round(total * 100), iso, name, lines.size).joinToString("|")).substring(0, 12).uppercase()
        val seal = h.substring(0, 4) + "-" + h.substring(4, 8) + "-" + h.substring(8, 12)
        val newDebt = prevDebt + remaining
        // عمولة المندوب (نفس createInvoice في تطبيق الويب)
        val raw = total - totalCost - loyAmt
        var repName = ""; var comm = 0.0; var storeNet = raw; var showRep = true; var repOk = false
        if (repId != null) {
            val ra = settings.optJSONArray("salesReps")
            var rep: JSONObject? = null
            if (ra != null) for (i in 0 until ra.length()) { val x = ra.optJSONObject(i); if (x != null && x.optString("id") == repId) { rep = x; break } }
            if (rep != null) {
                repOk = true; repName = rep.optString("name")
                showRep = if (rep.has("showOnInvoice")) rep.optBoolean("showOnInvoice", true) else settings.optBoolean("defaultShowRepOnInvoice", true)
                val type = rep.optString("commissionType").ifEmpty { settings.optString("repCommissionDefaultType").ifEmpty { "percentage_profit" } }
                val rate = rep.optDouble("commissionRate", 0.0)
                val pieces = (0 until items.length()).map { items.getJSONObject(it) }.filter { !it.optBoolean("isGift", false) }.sumOf { if (it.has("deductedPieces")) it.optDouble("deductedPieces") else it.optDouble("quantity") }
                comm = when (type) {
                    "percentage_sales" -> Math.round(total * rate / 100).toDouble()
                    "fixed_per_invoice" -> Math.round(Math.max(0.0, rate)).toDouble()
                    "fixed_per_piece" -> Math.round(Math.max(0.0, pieces * rate)).toDouble()
                    else -> Math.round(Math.max(0.0, raw * rate / 100)).toDouble()
                }
                storeNet = Math.max(0.0, raw - comm)
            }
        }
        val invId = "inv_" + System.currentTimeMillis() + "_" + (1000..9999).random().toString(36)
        val inv = JSONObject().put("id", invId).put("storeCode", code).put("seal", seal).put("ownerUid", s.uid)
            .put("invoiceNumber", number).put("date", iso).put("createdAt", iso).put("updatedAt", iso)
            .put("type", if (credit) "credit" else "direct")
            .put("customerId", if (custObj != null) customer!!.id else "").put("customerName", name)
            .put("customerPhone", customer?.phone ?: "").put("items", items)
            .put("showDiscountColumn", pr.showDiscountColumn).put("showGiftColumn", pr.showGiftColumn)
            .put("subtotal", subtotal).put("discount", disc).put("total", total).put("paidAmount", paidAmt)
            .put("remainingAmount", remaining).put("previousDebt", prevDebt).put("currentTotalDebt", newDebt)
            .put("debtApplied", custObj != null && remaining > 0).put("paymentDueDate", "").put("status", status)
            .put("notes", "").put("totalCost", totalCost).put("netProfit", total - totalCost - loyAmt)
            .put("salesRepCommission", comm).put("storeNetProfit", storeNet).put("showRepOnInvoice", showRep)
        if (repOk) inv.put("salesRepId", repId).put("salesRepName", repName)
        val loyEarned = if (custObj != null) Loyalty.earned(loy, total - loyAmt, total - totalCost - loyAmt) else 0.0
        if (loyPts > 0) inv.put("loyaltyPoints", loyPts).put("loyaltyAmount", loyAmt)
        if (loyEarned > 0) inv.put("loyaltyEarned", loyEarned)
        // ربط القائمة بالشفت المفتوح على هذا الجهاز وتحديث عدّاداته (كما في تطبيق الويب)
        var shiftObj: JSONObject? = null
        if (shiftId != null) {
            val so: JSONObject? = if (delta) Cloud.getDoc(cfg, "r_shifts", shiftId) else {
                val a = doc.optJSONArray("shifts"); var f: JSONObject? = null
                if (a != null) for (i in 0 until a.length()) { val x = a.optJSONObject(i); if (x != null && x.optString("id") == shiftId) { f = x; break } }
                f
            }
            if (so != null && so.optString("status") == "active") {
                inv.put("shiftId", shiftId)
                val ids = so.optJSONArray("invoicesIds") ?: JSONArray().also { so.put("invoicesIds", it) }
                ids.put(invId)
                so.put("invoicesCount", so.optInt("invoicesCount", 0) + 1)
                    .put("totalSales", so.optDouble("totalSales", 0.0) + total)
                    .put("totalPaid", so.optDouble("totalPaid", 0.0) + paidAmt)
                    .put("totalRemaining", so.optDouble("totalRemaining", 0.0) + remaining)
                    .put("totalCost", so.optDouble("totalCost", 0.0) + totalCost)
                    .put("totalProfit", so.optDouble("totalProfit", 0.0) + (total - totalCost - loyAmt))
                shiftObj = so
            }
        }
        // خصم المخزون
        val deduct = HashMap<String, Double>()
        for (k in 0 until items.length()) {
            val it = items.getJSONObject(k); val pid = it.optString("productId")
            val q = if (it.has("deductedPieces")) it.optDouble("deductedPieces", 0.0) else it.optDouble("quantity", 0.0)
            deduct[pid] = (deduct[pid] ?: 0.0) + q
        }
        for ((id, d) in deduct) {
            val o = prodObjs[id] ?: continue
            o.put("stock", Math.max(0.0, round3(o.optDouble("stock", 0.0) - d))).put("updatedAt", iso)
            val sold = serials[id]
            if (sold != null && sold.isNotEmpty()) {
                val left = serialsOf(o).filter { it !in sold }
                if (left.isNotEmpty()) o.put("serials", JSONArray(left)) else o.remove("serials")
            }
        }
        val ptsDelta = loyEarned - loyPts
        val custChanged = custObj != null && (remaining > 0 || ptsDelta != 0.0)
        if (custObj != null && remaining > 0) custObj.put("totalDebt", newDebt).put("updatedAt", iso)
        if (custObj != null && ptsDelta != 0.0) custObj.put("loyaltyPoints", Math.max(0.0, Math.round((custObj.optDouble("loyaltyPoints", 0.0) + ptsDelta) * 1e6) / 1e6)).put("updatedAt", iso)
        // الكتابة
        if (delta) {
            Cloud.upsertDoc(cfg, "r_invoices", invId, inv)
            for ((id, o) in prodObjs) Cloud.upsertDoc(cfg, "r_products", id, o)
            if (custObj != null && custChanged) Cloud.upsertDoc(cfg, "r_customers", customer!!.id, custObj)
            if (secretNew) Cloud.upsertDoc(cfg, "r_meta", "settings", JSONObject().put("v", settings))
            val so = shiftObj
            if (so != null) Cloud.upsertDoc(cfg, "r_shifts", so.optString("id"), so)
        } else {
            val na = JSONArray(); na.put(inv)
            for (i in 0 until invArr.length()) na.put(invArr.get(i))
            doc.put("invoices", na)
            Cloud.upsertDoc(cfg, "stores", docId, doc)
        }
        val cu = settings.optString("currency", "د.ع").ifEmpty { "د.ع" }
        val txt = listOf(Tg.head(s, "🛒 <b>بيع قائمة</b>"), "🧾 <code>$number</code>", "👤 ${Tg.e(name)}",
            "الإجمالي: <b>${java.text.NumberFormat.getInstance(Locale.US).format(Math.round(total))} $cu</b>",
            if (remaining > 0) "المتبقي (دين): ${java.text.NumberFormat.getInstance(Locale.US).format(Math.round(remaining))} $cu" else "").filter { it.isNotEmpty() }.joinToString("\n")
        Tg.notify(s, settings, if (remaining > 0) "creditSale" else "invoiceSold", txt, if (custObj != null) customer!!.id else null, if (custObj != null) txt else null)
        return number
    }

    /** قراءة بيانات المتجر الخام من السحابة. */
    suspend fun fetchRaw(s: Session, prev: JSONObject? = null): JSONObject {
        val cfg = s.cloud ?: CloudCfg.MAIN
        var prods = JSONArray()
        var custs = JSONArray()
        var invs = JSONArray()
        var fromRows = false
        var paysArr = JSONArray()
        var shiftsArr = JSONArray()
        var settingsObj = JSONObject()
        var seqCursor = 0L
        var fullAt = System.currentTimeMillis()
        if (cfg.delta) {
            // تحميل تزايدي: نبدأ من النسخة المحفوظة على الجهاز ونطلب ما تغيّر بعد مؤشر seq فقط؛ ونعيد تحميلاً كاملاً كل 6 ساعات لإصلاح أي فرق.
            val usePrev = prev != null && prev.optBoolean("fromRows", false) && prev.has("seqCursor") &&
                System.currentTimeMillis() - prev.optLong("fullAt", 0L) < 6L * 3600_000L
            val keys = mapOf("r_products" to "products", "r_customers" to "customers", "r_invoices" to "invoices", "r_payments" to "payments", "r_shifts" to "shifts")
            val maps = keys.keys.associateWith { LinkedHashMap<String, JSONObject>() }
            if (usePrev) {
                fullAt = prev!!.optLong("fullAt", fullAt)
                for ((coll, k) in keys) { val a = prev.optJSONArray(k) ?: continue; for (i in 0 until a.length()) a.optJSONObject(i)?.let { o -> maps[coll]!![o.optString("id")] = o } }
            }
            var cur = if (usePrev) prev!!.optLong("seqCursor", 0L) else 0L
            val rows = Cloud.getChangesSince(cfg, cur)
            for (i in 0 until rows.length()) {
                val r = rows.getJSONObject(i)
                val m = maps[r.optString("collection")] ?: continue
                val d = r.optJSONObject("data"); val id = (d?.optString("id") ?: "").ifEmpty { r.optString("id") }
                cur = Math.max(cur, r.optLong("seq", 0L))
                if (d == null || d.optBoolean("_deleted", false)) m.remove(id) else m[id] = d
            }
            fun arr(c: String) = JSONArray().also { a -> maps[c]!!.values.forEach { a.put(it) } }
            prods = arr("r_products"); custs = arr("r_customers"); invs = arr("r_invoices")
            fromRows = prods.length() + custs.length() + invs.length() > 0
            if (fromRows) {
                paysArr = arr("r_payments"); shiftsArr = arr("r_shifts"); seqCursor = cur
                settingsObj = Cloud.getDoc(cfg, "r_meta", "settings")?.optJSONObject("v") ?: JSONObject()
            }
        }
        if (!fromRows) { // قبل ترحيل المحل لنظام التغييرات، أو سحابة عادية: الوثيقة الكاملة
            val doc = Cloud.getDoc(cfg, "stores", "store_${s.uid}") ?: JSONObject()
            prods = doc.optJSONArray("products") ?: JSONArray()
            custs = doc.optJSONArray("customers") ?: JSONArray()
            invs = doc.optJSONArray("invoices") ?: JSONArray()
            paysArr = doc.optJSONArray("payments") ?: JSONArray()
            shiftsArr = doc.optJSONArray("shifts") ?: JSONArray()
            settingsObj = doc.optJSONObject("settings") ?: JSONObject()
        }
        return JSONObject().put("products", prods).put("customers", custs).put("invoices", invs).put("payments", paysArr)
            .put("shifts", shiftsArr).put("settings", settingsObj).put("cachedAt", isoNow())
            .put("fromRows", fromRows).put("seqCursor", seqCursor).put("fullAt", fullAt)
    }

    /** يقرأ من السحابة ويحفظ نسخة على الجهاز؛ وعند انقطاع الإنترنت يستعمل آخر نسخة محفوظة. */
    /** القراءة والتحليل كلها في الخلفية: التحليل لآلاف المواد والفواتير كان يجمّد الشاشة على الخيط الرئيسي. */
    suspend fun load(s: Session, cacheFile: java.io.File? = null, cachedOnly: Boolean = false): StoreSummary =
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { loadImpl(s, cacheFile, cachedOnly) }

    private suspend fun loadImpl(s: Session, cacheFile: java.io.File?, cachedOnly: Boolean): StoreSummary {
        var offline = false
        val raw: JSONObject = if (cachedOnly && cacheFile != null) JSONObject(cacheFile.readText()) else try {
            fetchRaw(s, if (cacheFile != null && cacheFile.exists()) try { JSONObject(cacheFile.readText()) } catch (e: Exception) { null } else null).also { r -> if (cacheFile != null) try { cacheFile.writeText(r.toString()) } catch (e: Exception) { } }
        } catch (e: Exception) {
            if (cacheFile != null && cacheFile.exists()) { offline = true; JSONObject(cacheFile.readText()) } else throw e
        }
        val prods = raw.optJSONArray("products") ?: JSONArray()
        val custs = raw.optJSONArray("customers") ?: JSONArray()
        val invs = raw.optJSONArray("invoices") ?: JSONArray()
        val paysArr = raw.optJSONArray("payments") ?: JSONArray()
        val shiftsArr = raw.optJSONArray("shifts") ?: JSONArray()
        val settingsObj = raw.optJSONObject("settings") ?: JSONObject()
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
                p.optDouble("piecesPerCarton", 0.0), p.optDouble("piecesPerDozen", 0.0), p.optString("unit", ""),
                p.optBoolean("trackSerials", false), serialsOf(p), nearestExpiry(p),
                p.optString("priceCurrency") == "USD" && p.optJSONObject("usdPrices") != null,
                p.optJSONObject("usdPrices")?.optDouble("cost", 0.0) ?: 0.0, p.optJSONObject("usdPrices")?.optDouble("retail", 0.0) ?: 0.0, p.optJSONObject("usdPrices")?.optDouble("wholesale", 0.0) ?: 0.0,
                p.optJSONArray("purchaseLog")?.toString() ?: ""))
        }
        var debtors = 0
        var debt = 0.0
        val custList = ArrayList<Cust>()
        for (i in 0 until custs.length()) {
            val c = custs.optJSONObject(i) ?: continue
            val d = c.optDouble("totalDebt", 0.0)
            custList.add(Cust(c.optString("id"), c.optString("name"), c.optString("phone"), d, c.optString("createdAt"), c.optDouble("loyaltyPoints", 0.0)))
            if (d > 0) { debtors++; debt += d }
        }
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        var tTotal = 0.0
        var tCount = 0
        val recent = ArrayList<Pair<String, RecentInvoice>>()
        val allInv = ArrayList<Pair<String, Inv>>()
        for (i in 0 until invs.length()) {
            val v = invs.optJSONObject(i) ?: continue
            val status = v.optString("status", "")
            if (status == "cancelled" || status == "canceled" || status == "deleted") continue
            val d = v.optString("date", "")
            val total = v.optDouble("total", 0.0)
            val key = v.optString("createdAt", d).ifEmpty { d }
            // اليوم بتوقيت بغداد: نقارن بداية التاريخ كما في الوثيقة
            if (status != "returned" && localTime(d).startsWith(today)) { tTotal += total; tCount++ }
            val cash = v.optDouble("remainingAmount", 0.0) <= 0.0
            val name = v.optString("customerName", "")
            val no = v.optString("invoiceNumber", "")
            val title = "قائمة #$no" + if (!cash && name.isNotEmpty()) " · $name" else ""
            recent.add(key to RecentInvoice(title, localTime(d), total, cash))
            val its = v.optJSONArray("items") ?: JSONArray()
            val lines = (0 until its.length()).mapNotNull { k ->
                its.optJSONObject(k)?.let { o ->
                    val q = o.optDouble("quantity", 0.0)
                    o.optString("productName", o.optString("name", "")) + " × " + (if (q % 1.0 == 0.0) q.toLong().toString() else q.toString()) + " = " + Math.round(o.optDouble("total", 0.0))
                }
            }
            allInv.add(key to Inv(v.optString("id"), no, localTime(d), v.optString("customerId"), name,
                v.optString("type") == "credit", total, v.optDouble("paidAmount", 0.0), v.optDouble("remainingAmount", 0.0), v.optDouble("discount", 0.0), lines,
                status, (0 until its.length()).mapNotNull { k -> its.optJSONObject(k)?.let { o ->
                    InvItem(k, o.optString("productId"), o.optString("productName", o.optString("name", "")), o.optDouble("quantity", 0.0), o.optDouble("returnedQuantity", 0.0), o.optDouble("unitPrice", 0.0), o.optDouble("costPrice", 0.0),
                        o.optDouble("discount", 0.0), o.optBoolean("isGift", false), o.optBoolean("hiddenFromPrint", false), serialsOf(o),
                        o.optString("unitType"), o.optDouble("piecesPerCarton", 0.0), o.optString("packLabel")) } },
                v.optDouble("totalReturnedAmount", 0.0), v.optDouble("previousDebt", 0.0), v.optDouble("currentTotalDebt", 0.0),
                v.optDouble("netProfit", total - v.optDouble("totalCost", 0.0)), v.optString("shiftId"), d, v.optString("salesRepId"), v.optDouble("salesRepCommission", 0.0), v.optString("seal"),
                if (v.optBoolean("showRepOnInvoice", true)) v.optString("salesRepName") else "", v.optString("paymentDueDate"), v.optBoolean("debtApplied", true)))
        }
        recent.sortByDescending { it.first }
        allInv.sortByDescending { it.first }
        return StoreSummary(prods.length(), low, custs.length(), debtors, debt, tTotal, tCount, recent.take(5).map { it.second }, items, custList.sortedBy { it.name }, allInv.map { it.second },
            (0 until paysArr.length()).mapNotNull { paysArr.optJSONObject(it) }.sortedByDescending { it.optString("date") }.take(500).map {
                Pay(it.optString("id"), it.optString("customerId"), it.optDouble("amount", 0.0), localTime(it.optString("date")), it.optString("notes"),
                    it.optString("receiptNumber"), it.optBoolean("voided", false), (it.optJSONArray("allocations")?.length() ?: 0) > 0, it.optString("employee"))
            },
            (settingsObj.optJSONArray("customerDebtEntries") ?: JSONArray()).let { a ->
                (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map {
                    DebtEntry(it.optString("id"), it.optString("customerId"), it.optDouble("amount", 0.0), localTime(it.optString("date")), it.optString("notes"), it.optString("receiptNumber"), it.optString("employee"))
                }
            },
            ShiftRepo.parseShifts(shiftsArr, settingsObj),
            ShiftRepo.parsePresets(settingsObj),
            (settingsObj.optJSONArray("expenses") ?: JSONArray()).let { a ->
                (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { Exp(it.optString("date").take(10), it.optString("category"), it.optDouble("amount", 0.0), it.optString("id"), it.optString("description"), it.optInt("shiftNumber", 0)) }
            },
            (settingsObj.optJSONArray("incomes") ?: JSONArray()).let { a ->
                (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map {
                    val amt = Math.max(0.0, it.optDouble("amount", 0.0))
                    Income(it.optString("date").take(10), amt, when (it.optString("profitMode")) { "full" -> amt; "partial" -> Math.max(0.0, Math.min(amt, it.optDouble("profitAmount", 0.0))); else -> 0.0 }, it.optString("id"), it.optString("category"), it.optString("description"))
                }
            },
            settingsObj.optBoolean("checkerPlus", false) && settingsObj.optBoolean("enableCheckerPlus", true),
            (settingsObj.optJSONArray("salesReps") ?: JSONArray()).let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.filter { it.optBoolean("isActive", true) }.map { it.optString("id") to it.optString("name") } },
            (settingsObj.optJSONArray("deliveryCompanies") ?: JSONArray()).let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { it.optString("id") to it.optString("name") } },
            settingsObj.optString("storeName"), settingsObj, offline, raw.optString("cachedAt"))
    }
}

/** نقاط الولاء: نفس معادلات utils/loyalty.ts في الويب. */
object Loyalty {
    fun of(settings: JSONObject): JSONObject {
        val d = JSONObject().put("enabled", false).put("promptMin", 1).put("earnBy", "sales").put("earnStep", 100000).put("earnPoints", 1).put("pointValue", 1000).put("pointCurrency", "store")
        val o = settings.optJSONObject("loyalty")
        if (o != null) for (k in o.keys()) d.put(k, o.get(k))
        return d
    }
    fun pointValue(l: JSONObject, usdRate: Double): Double {
        val v = l.optDouble("pointValue", 0.0)
        return if (l.optString("pointCurrency") == "USD") v * usdRate else v
    }
    fun earned(l: JSONObject, sales: Double, profit: Double): Double {
        val step = l.optDouble("earnStep", 0.0); val pts = l.optDouble("earnPoints", 0.0)
        if (!l.optBoolean("enabled", false) || step <= 0 || pts <= 0) return 0.0
        val basis = if (l.optString("earnBy") == "profit") profit else sales
        return if (basis > 0) Math.floor(basis / step) * pts else 0.0
    }
    fun fmt(n: Double): String = (Math.round(n * 1000) / 1000.0).let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() }
    /** عكس أثر القائمة المحذوفة/المُرجعة: تُردّ النقاط المصروفة وتُسحب المكتسبة. */
    fun reverseDelta(inv: JSONObject): Double = inv.optDouble("loyaltyPoints", 0.0) - inv.optDouble("loyaltyEarned", 0.0)
}
