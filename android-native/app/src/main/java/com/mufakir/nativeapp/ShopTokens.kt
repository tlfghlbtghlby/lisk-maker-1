package com.mufakir.nativeapp

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * رمز دخول سحابة المحل: بدل الاعتماد على المفتاح العام وحده، نأخذ رمزاً مؤقتاً من shop-auth (الخادم) ثم نجدده بـ refresh_token.
 * أي فشل => نبقى على المفتاح العام كما كان، فلا ينقطع شيء أثناء الانتقال. السحابة الرئيسية لا تتأثر.
 */
object ShopTokens {
    private class Tok(val access: String, val refresh: String, val expMs: Long)

    @Volatile private var uid: String = ""
    @Volatile private var pwHash: String = ""
    private var tok: Tok? = null
    private var tokUrl: String = ""
    private var failUntil = 0L

    fun setOwner(s: Session?) {
        synchronized(this) {
            val nu = s?.uid ?: ""
            if (nu != uid) { tok = null; failUntil = 0L }
            uid = nu
            pwHash = s?.pwHash ?: ""
            if (s == null) { tok = null }
            Unit
        }
    }

    /** قيمة Authorization (بدون "Bearer ") لهذا الاتصال: رمز المحل إن توفر وإلا المفتاح العام. تُستدعى من خيوط الشبكة. */
    fun bearer(cfg: CloudCfg): String {
        if (cfg.url == CloudCfg.MAIN.url) return cfg.key
        return synchronized(this) { access(cfg) } ?: cfg.key
    }

    private fun valid(t: Tok?, cfg: CloudCfg, margin: Long) = t != null && tokUrl == cfg.url && t.expMs - System.currentTimeMillis() > margin

    private fun access(cfg: CloudCfg): String? {
        val cur = tok
        if (valid(cur, cfg, 60_000L)) return cur!!.access
        val now = System.currentTimeMillis()
        if (now < failUntil) return if (valid(cur, cfg, 0L)) cur!!.access else null
        var n: Tok? = null
        if (cur != null && tokUrl == cfg.url && cur.refresh.isNotEmpty()) n = refresh(cfg, cur)
        if (n == null) n = login(cfg)
        if (n != null) { tok = n; tokUrl = cfg.url; failUntil = 0L; return n.access }
        failUntil = now + 20_000L
        return if (valid(cur, cfg, 0L)) cur!!.access else null
    }

    private fun post(url: String, apikey: String, body: JSONObject): Pair<Int, String>? = try {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"; c.connectTimeout = 15000; c.readTimeout = 30000; c.doOutput = true
            c.setRequestProperty("apikey", apikey); c.setRequestProperty("Authorization", "Bearer $apikey")
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            code to ((if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "")
        } finally { c.disconnect() }
    } catch (e: Exception) { null }

    private fun parse(j: JSONObject): Tok? {
        val at = j.optString("access_token", "")
        if (at.isEmpty()) return null
        val exp = if (j.has("expires_at")) j.optLong("expires_at") * 1000L else System.currentTimeMillis() + j.optLong("expires_in", 3600L) * 1000L
        return Tok(at, j.optString("refresh_token", ""), exp)
    }

    private fun refresh(cfg: CloudCfg, t: Tok): Tok? {
        val (code, txt) = post(cfg.url + "/auth/v1/token?grant_type=refresh_token", cfg.key, JSONObject().put("refresh_token", t.refresh)) ?: return null
        if (code !in 200..299) return null
        return try { parse(JSONObject(txt)) } catch (e: Exception) { null }
    }

    private fun login(cfg: CloudCfg): Tok? {
        if (uid.isEmpty() || pwHash.isEmpty()) return null
        val main = CloudCfg.MAIN
        val (code, txt) = post(main.url + "/functions/v1/shop-auth", main.key, JSONObject().put("uid", uid).put("passwordHash", pwHash)) ?: return null
        if (code !in 200..299) return null
        return try { JSONObject(txt).optJSONObject("session")?.let { parse(it) } } catch (e: Exception) { null }
    }
}
