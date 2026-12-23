package com.mufakir.nativeapp

import android.content.Context
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * ميزات الحساب التي يتحكم بها المدير العام (إيقاف أو تفعيل لمدة محددة).
 * تُحفظ داخل التطبيق ولا تحتاج إنترنت: تنتهي المدة في وقتها حتى لو انقطع الاتصال.
 * الوقت يُحسب بساعة لا تتراجع حتى لا تُمدَّد المدة بتأخير ساعة الجهاز.
 */
object Features {
    private const val P = "mufakir_features"
    private val KEYS = listOf(
        "enableShifts", "enableSalesReps", "enableSupervisor", "enableEmployee", "enableCustomerPriceChecker",
        "enableTelegram", "enableModernDesign", "enableWholesalePrice", "enableSpecialPrice", "enableAccounting",
        "enableStaff", "enableCheckerPlus", "enableSessions",
    )
    private val DEFAULTS = mapOf("enableCheckerPlus" to false, "enableSalesReps" to false)

    /** أقصى وقت شوهد على الجهاز (لا يتراجع). */
    fun now(ctx: Context): Long {
        val sp = ctx.getSharedPreferences(P, Context.MODE_PRIVATE)
        val t = System.currentTimeMillis()
        val last = sp.getLong("last_seen", 0L)
        val eff = maxOf(t, last)
        if (eff != last) sp.edit().putLong("last_seen", eff).apply()
        return eff
    }

    private fun parseIso(s: String): Long = try {
        val f = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US)
        f.timeZone = TimeZone.getTimeZone("UTC")
        f.parse(s.take(19))?.time ?: 0L
    } catch (e: Exception) { 0L }

    /** يحفظ علامات الميزات ومددها من وثيقة حساب الزبون. */
    fun save(ctx: Context, uid: String, user: JSONObject) {
        val flags = JSONObject()
        for (k in KEYS) if (user.has(k)) flags.put(k, user.optBoolean(k, true))
        val timers = user.optJSONObject("featureTimers") ?: JSONObject()
        ctx.getSharedPreferences(P, Context.MODE_PRIVATE).edit()
            .putString("flags_$uid", flags.toString()).putString("timers_$uid", timers.toString()).apply()
    }

    private fun flags(ctx: Context, uid: String): JSONObject = try {
        JSONObject(ctx.getSharedPreferences(P, Context.MODE_PRIVATE).getString("flags_$uid", "{}") ?: "{}")
    } catch (e: Exception) { JSONObject() }

    private fun timers(ctx: Context, uid: String): JSONObject = try {
        JSONObject(ctx.getSharedPreferences(P, Context.MODE_PRIVATE).getString("timers_$uid", "{}") ?: "{}")
    } catch (e: Exception) { JSONObject() }

    /** هل الميزة تعمل الآن؟ (علامة التفعيل + داخل نافذتها الزمنية إن وُجدت). */
    fun on(ctx: Context, uid: String, key: String, fallback: Boolean? = null): Boolean {
        val f = flags(ctx, uid)
        val def = fallback ?: (DEFAULTS[key] ?: true)
        val enabled = if (f.has(key)) f.optBoolean(key, def) else def
        if (!enabled) return false
        val w = timers(ctx, uid).optJSONObject(key) ?: return true
        val t = now(ctx)
        val from = w.optString("from", "")
        val to = w.optString("to", "")
        if (from.isNotEmpty()) { val ms = parseIso(from); if (ms > 0 && t < ms) return false }
        if (to.isNotEmpty()) { val ms = parseIso(to); if (ms > 0 && t > ms) return false }
        return true
    }

    /** يحدّث الجلسة بالميزات الفعّالة الآن، وقائمة المعطّل منها في off. */
    fun apply(ctx: Context, s: Session): Session {
        val off = KEYS.filter { !on(ctx, s.uid, it, fallbackFor(s, it)) }.toSet()
        return s.copy(
            tgOk = "enableTelegram" !in off,
            shiftsOn = "enableShifts" !in off,
            plusOk = "enableCheckerPlus" !in off,
            off = off,
        )
    }

    // قبل أول مزامنة نعتمد قيم الجلسة المحفوظة عند الدخول
    private fun fallbackFor(s: Session, key: String): Boolean? = when (key) {
        "enableTelegram" -> s.tgOk
        "enableShifts" -> s.shiftsOn
        "enableCheckerPlus" -> s.plusOk
        else -> null
    }

    /**
     * يجلب الحساب ويحدّث الميزات، ويرجع الجلسة بإعداد السحابة الجديد (مثل تفعيل نظام التغييرات) إن تغيّر.
     * يرجع null إن تعذّر الجلب (دون إنترنت) فتبقى الجلسة كما هي.
     */
    /** سبب إيقاف الحساب أثناء الاستخدام (معطّل أو منتهي الاشتراك) ويُملأ عند الفحص الدوري؛ null = الحساب سليم. */
    @Volatile var blockedMsg: String? = null

    suspend fun refreshSession(ctx: Context, s: Session): Session? = try {
        val u = Cloud.getOwnAccount(s.uid, s.pwHash)
        if (u == null) null else {
            blockedMsg = when {
                u.has("isActive") && !u.optBoolean("isActive", true) -> "هذا الحساب معطّل من قبل الإدارة."
                !u.optBoolean("isPermanent", false) && u.optString("trialExpiresAt", "").let { e -> e.isNotEmpty() && Auth.parseIso(e).let { ms -> ms in 1 until System.currentTimeMillis() } } -> "انتهت صلاحية هذا الحساب. راجع الإدارة لتجديد الاشتراك."
                else -> null
            }
            save(ctx, s.uid, u)
            val cc = u.optJSONObject("cloud")
            val priv = if (cc != null && cc.optBoolean("enabled", false) && cc.optString("url").isNotEmpty() && cc.optString("anonKey").isNotEmpty())
                CloudCfg(cc.getString("url").trimEnd('/'), cc.getString("anonKey"), cc.optBoolean("delta", false)) else null
            // حساب يلزمه سحابة خاصة ولم يعد لها إعداد صالح: لا نترك الجهاز يتحول إلى السحابة الرئيسية، نُبقي الإعداد الحالي
            if (u.optBoolean("requiresCloud", false) && priv == null) s
            else if (priv == s.cloud) s else s.copy(cloud = priv)
        }
    } catch (e: Exception) { null }

    /** جلب الحساب من السحابة وحفظه محلياً (يفشل بصمت دون إنترنت فتبقى النسخة المحفوظة). */
    suspend fun refresh(ctx: Context, uid: String): Boolean = try {
        val u = Cloud.getOwnAccount(uid, SessionStore.load(ctx)?.pwHash ?: "")
        if (u != null) { save(ctx, uid, u); true } else false
    } catch (e: Exception) { false }
}
