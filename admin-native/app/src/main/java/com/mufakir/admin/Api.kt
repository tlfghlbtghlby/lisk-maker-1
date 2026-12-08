package com.mufakir.admin

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class ApiError(message: String, val code: Int = 0) : Exception(message)

/** كل عمليات الإدارة تمر عبر دالة الخادم shop-cloud-admin بمفتاح الإدارة فقط (لا كتابة مباشرة على القاعدة). */
object Api {
    private const val BASE = "https://obodoxxzolgcwvzkkoua.supabase.co/functions/v1/"

    suspend fun call(key: String, action: String, fn: String = "shop-cloud-admin", build: JSONObject.() -> Unit = {}): JSONObject = withContext(Dispatchers.IO) {
        val body = JSONObject().put("key", key).put("action", action)
        body.build()
        val c = URL(BASE + fn).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 15000
            c.readTimeout = 60000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            val j = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
            if (code == 401) throw ApiError("مفتاح الإدارة غير صحيح.", 401)
            if (code == 503) throw ApiError("لم يُضبط مفتاح الإدارة على الخادم بعد.", 503)
            if (code !in 200..299) throw ApiError(j.optString("message").ifEmpty { j.optString("error").ifEmpty { "خطأ $code" } }, code)
            j
        } catch (e: ApiError) {
            throw e
        } catch (e: Exception) {
            throw ApiError("تعذر الاتصال بالخادم. تحقق من الإنترنت.")
        } finally {
            c.disconnect()
        }
    }
}
