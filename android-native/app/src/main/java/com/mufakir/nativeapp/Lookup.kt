package com.mufakir.nativeapp

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class LookupHit(
    val name: String,
    val category: String? = null,
    val unit: String? = null,
    val perCarton: Double? = null,
    val cost: Double? = null,
    val retail: Double? = null,
    val source: String, // catalog | global
    val translated: Boolean = true,
)

/** نفس بحث تطبيق الويب: الكتالوج المشترك أولاً، ثم قواعد البيانات العالمية المفتوحة، مع ضمان الاسم عربياً. */
object ProductLookup {
    suspend fun find(code: String): LookupHit? {
        val c = code.trim()
        if (c.length < 3) return null
        catalog(c)?.let { return it }
        return global(c)
    }

    private fun JSONObject.dbl(k: String): Double? = if (isNull(k) || !has(k)) null else optString(k).toDoubleOrNull()
    private fun JSONObject.txt(k: String): String? = if (isNull(k)) null else optString(k).trim().ifEmpty { null }

    private suspend fun catalog(c: String): LookupHit? = try {
        val t = Cloud.rpc(CloudCfg.MAIN, "catalog_lookup", JSONObject().put("p_barcode", c))
        val o = JSONArray(t).optJSONObject(0)
        val name = o?.txt("name")
        if (o == null || name == null) null else {
            val ar = ensureArabic(name)
            LookupHit(
                ar.first, o.txt("category"), o.txt("unit"), o.dbl("pieces_per_carton")?.takeIf { it > 0 },
                o.dbl("cost_price")?.takeIf { it > 0 }, o.dbl("retail_price")?.takeIf { it > 0 }, "catalog", ar.second,
            )
        }
    } catch (e: Exception) { null }

    private suspend fun getText(url: String): String? = withContext(Dispatchers.IO) {
        try {
            val c = URL(url).openConnection() as HttpURLConnection
            try {
                c.connectTimeout = 8000; c.readTimeout = 8000
                c.setRequestProperty("User-Agent", "AlMufakir/1.0 (Android)")
                if (c.responseCode !in 200..299) null else c.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            } finally { c.disconnect() }
        } catch (e: Exception) { null }
    }

    private fun off(host: String, path: String, defCat: String): suspend (String) -> Pair<String, String>? = { code ->
        val t = getText("https://$host/$path/$code.json")
        val j = t?.let { try { JSONObject(it) } catch (e: Exception) { null } }
        val p = j?.optJSONObject("product")
        if (j == null || p == null || j.optInt("status") != 1) null else {
            val n = p.optString("product_name_ar").ifEmpty { p.optString("product_name") }.ifEmpty { p.optString("generic_name") }
            val tag = p.optJSONArray("categories_tags")?.optString(0)?.replace(Regex("^[a-z]{2}:"), "")
            if (n.isBlank()) null else n.trim() to (tag?.ifEmpty { null } ?: defCat)
        }
    }

    private suspend fun books(code: String): Pair<String, String>? {
        val t = getText("https://www.googleapis.com/books/v1/volumes?q=isbn:$code") ?: return null
        return try {
            val v = JSONObject(t).optJSONArray("items")?.optJSONObject(0)?.optJSONObject("volumeInfo") ?: return null
            val title = v.optString("title")
            if (title.isBlank()) null else (title + (v.optString("subtitle").takeIf { it.isNotBlank() }?.let { " - $it" } ?: "")) to "كتب وقرطاسية"
        } catch (e: Exception) { null }
    }

    private suspend fun global(code: String): LookupHit? {
        val found: Pair<String, String>? = coroutineScope {
            listOf(
                async { off("world.openfoodfacts.org", "api/v2/product", "مواد غذائية")(code) },
                async { off("world.openbeautyfacts.org", "api/v2/product", "كوزمتك وعناية شخصية")(code) },
                async { off("world.openproductsfacts.org", "api/v0/product", "أدوات ومنزليات")(code) },
                async { books(code) },
            ).map { runCatching { it.await() }.getOrNull() }.firstOrNull { it != null }
        }
        if (found == null) return null
        val n = ensureArabic(found.first)
        val cat = ensureArabic(found.second).first
        return LookupHit(n.first, cat.ifBlank { "عام" }, null, null, null, null, "global", n.second)
    }

    // ---------- العربية ----------
    private val LATIN = Regex("[A-Za-z]")
    private val ARABIC = Regex("[\\u0600-\\u06FF]")

    private fun mostlyArabic(t: String): Boolean {
        val a = ARABIC.findAll(t).count(); val l = LATIN.findAll(t).count()
        return a > 0 && l <= a * 0.35
    }

    fun normalizeUnits(text: String): String = text
        .replace(Regex("(\\d+(?:[.,]\\d+)?)\\s*(?:ml|mL|ML|Ml|مللي(?:لتر)?)(?![A-Za-z\\u0600-\\u06FF])"), "$1 مل")
        .replace(Regex("(\\d+(?:[.,]\\d+)?)\\s*(?:kg|KG|Kg|kgs|كيلو\\s*غرام|كيلوغرام|كيلو)(?![A-Za-z\\u0600-\\u06FF])"), "$1 كغم")
        .replace(Regex("(\\d+(?:[.,]\\d+)?)\\s*(?:grams?|gms?|gr|g|G|غرام|جرام)(?![A-Za-z\\u0600-\\u06FF])"), "$1 غم")
        .replace(Regex("(\\d+(?:[.,]\\d+)?)\\s*(?:liters?|litres?|ltr|lt|l|L)(?![A-Za-z\\u0600-\\u06FF])"), "$1 لتر")
        .replace(Regex("(\\d+)\\s*(?:pcs|pc|pieces?)(?![A-Za-z\\u0600-\\u06FF])", RegexOption.IGNORE_CASE), "$1 قطعة")
        .replace(Regex("\\s{2,}"), " ").trim()

    /** الاسم عربياً ومعه: هل نجحت الترجمة؟ (false = بقي بلغته الأصلية ويحتاج مراجعة) */
    suspend fun ensureArabic(text: String): Pair<String, Boolean> {
        val src = normalizeUnits(text.trim())
        if (src.isEmpty() || !LATIN.containsMatchIn(src) || mostlyArabic(src)) return src to true
        val t = getText("https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ar&dt=t&q=" + URLEncoder.encode(src, "UTF-8"))
        if (t != null) {
            try {
                val parts = JSONArray(t).optJSONArray(0)
                val sb = StringBuilder()
                if (parts != null) for (i in 0 until parts.length()) sb.append(parts.optJSONArray(i)?.optString(0) ?: "")
                val out = sb.toString().trim()
                if (out.isNotEmpty() && mostlyArabic(out)) return normalizeUnits(out) to true
            } catch (e: Exception) { }
        }
        return src to false
    }
}
