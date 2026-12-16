package com.mufakir.staff

import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/** مفتاح التسجيل MFK2: عنوان سحابة المحل + مفتاحها العام + سرّ التسجيل. يكلّم التطبيق سحابة المحل مباشرة. */
class Key(val url: String, val anon: String, val secret: String)

object Api {
    private val URL_RE = Regex("^https://[a-z0-9-]{3,63}\\.supabase\\.co$", RegexOption.IGNORE_CASE)
    private val KEY_RE = Regex("^MFK2-([A-Za-z0-9_-]{40,1500})$")
    private val ANON_RE = Regex("^[A-Za-z0-9._-]{20,800}$")
    private val SECRET_RE = Regex("^[0-9a-f]{64}$")

    fun parse(raw: String): Key? {
        val m = KEY_RE.find(raw.trim()) ?: return null
        return try {
            val j = JSONObject(String(Base64.decode(m.groupValues[1], Base64.URL_SAFE), Charsets.UTF_8))
            val url = j.optString("r").trim().trimEnd('/')
            val anon = j.optString("k")
            val secret = j.optString("s")
            if (URL_RE.matches(url) && ANON_RE.matches(anon) && SECRET_RE.matches(secret)) Key(url, anon, secret) else null
        } catch (e: Exception) { null }
    }

    /** ينادي الدالة staff_api في سحابة المحل. الأخطاء: denied (المفتاح غير صالح أو أُوقف)، bad_request، offline، no_gateway. */
    suspend fun call(k: Key, op: String, arg: JSONObject = JSONObject()): JSONObject = withContext(Dispatchers.IO) {
        try {
            val c = URL("${k.url}/rest/v1/rpc/staff_api").openConnection() as HttpURLConnection
            c.requestMethod = "POST"
            c.connectTimeout = 15000
            c.readTimeout = 20000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("apikey", k.anon)
            c.setRequestProperty("Authorization", "Bearer ${k.anon}")
            c.outputStream.use { it.write(JSONObject().put("p_secret", k.secret).put("p_op", op).put("p_arg", arg).toString().toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            val txt = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            val j = try { JSONObject(txt) } catch (e: Exception) { null }
            c.disconnect()
            if (code in 200..299 && j != null) j
            else JSONObject().put("ok", false).put("error", if (code == 404) "no_gateway" else "http$code")
        } catch (e: Exception) {
            JSONObject().put("ok", false).put("error", "offline")
        }
    }

    fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

    /** PBKDF2-SHA256 بالمعاملات نفسها في برنامج التسجيل وويندوز الرئيسي: 50000 دورة، 32 بايت، الملح نص hex يُقرأ كنص. */
    fun pbkdf2(code: String, salt: String, iterations: Int = 50000): String =
        hex(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(PBEKeySpec(code.toCharArray(), salt.toByteArray(Charsets.UTF_8), iterations, 256)).encoded)
}
