package com.mufakir.nativeapp

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.File
import org.json.JSONObject
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** مزامنة صور المواد مع الحساب: المفتاح (من إعدادات المحل) وعدّادات هذه الجلسة تظهر في الإعدادات */
object ImgSync {
    var on by mutableStateOf(true)
    var up by mutableIntStateOf(0)
    var down by mutableIntStateOf(0)
    var fail by mutableIntStateOf(0)
}

/** صور المواد المحلية: مصغّرات JPEG داخل مجلد التطبيق، باسم معرّف المادة. */
object LocalImages {
    // ذاكرة مؤقتة محدودة الحجم: لا تتضخم مع آلاف المواد فتُبطئ التطبيق
    private val cache = object : android.util.LruCache<String, Bitmap>((Runtime.getRuntime().maxMemory() / 10).toInt().coerceAtMost(48 * 1024 * 1024)) {
        override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }
    private val thumbs = object : android.util.LruCache<String, Bitmap>((Runtime.getRuntime().maxMemory() / 16).toInt().coerceAtMost(24 * 1024 * 1024)) {
        override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }
    /** مصغّر جاهز في الذاكرة (دون قراءة ملف) أو null. */
    fun peek(id: String): Bitmap? = thumbs.get(id)
    /** مصغّر صغير للقوائم: يُقرأ بحجم مخفّض (يُستدعى من خيط خلفي). */
    fun thumb(ctx: Context, id: String): Bitmap? {
        if (id.isEmpty()) return null
        thumbs.get(id)?.let { return it }
        val f = file(ctx, id); if (!f.exists()) return null
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, o)
        var sample = 1
        while (maxOf(o.outWidth, o.outHeight) / (sample * 2) >= 220) sample *= 2
        val b = BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        thumbs.put(id, b); return b
    }
    private fun dir(ctx: Context) = File(ctx.filesDir, "product_images").apply { mkdirs() }
    private fun file(ctx: Context, id: String) = File(dir(ctx), id.replace(Regex("[^A-Za-z0-9_-]"), "_") + ".jpg")

    fun get(ctx: Context, id: String): Bitmap? {
        if (id.isEmpty()) return null
        cache.get(id)?.let { return it }
        val b = file(ctx, id).takeIf { it.exists() }?.let { BitmapFactory.decodeFile(it.path) } ?: return null
        cache.put(id, b); return b
    }

    fun bytes(ctx: Context, id: String): ByteArray? = file(ctx, id).takeIf { it.exists() }?.readBytes()

    fun has(ctx: Context, id: String) = file(ctx, id).exists()

    private fun scaled(src: Bitmap): Bitmap {
        val max = 480
        val r = max.toFloat() / maxOf(src.width, src.height)
        return if (r >= 1f) src else Bitmap.createScaledBitmap(src, (src.width * r).toInt(), (src.height * r).toInt(), true)
    }

    fun save(ctx: Context, id: String, bmp: Bitmap) {
        file(ctx, id).outputStream().use { scaled(bmp).compress(Bitmap.CompressFormat.JPEG, 82, it) }
        cache.remove(id); thumbs.remove(id)
    }

    /** يقرأ الصورة بحجم مصغّر (الصور الكاملة من الكاميرا قد تستهلك الذاكرة فيُغلق التطبيق). */
    private fun decodeSmall(open: () -> java.io.InputStream?): Bitmap? {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open()?.use { BitmapFactory.decodeStream(it, null, o) }
        var sample = 1
        while (maxOf(o.outWidth, o.outHeight) / sample > 1200) sample *= 2
        return open()?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
    }

    fun saveFromUri(ctx: Context, id: String, uri: Uri): Boolean = try {
        val bmp = decodeSmall { ctx.contentResolver.openInputStream(uri) }
        if (bmp != null) { save(ctx, id, bmp); true } else false
    } catch (e: Throwable) { false }

    fun saveFromFile(ctx: Context, id: String, f: File): Boolean = try {
        val bmp = decodeSmall { f.inputStream() }
        f.delete()
        if (bmp != null) { save(ctx, id, bmp); true } else false
    } catch (e: Throwable) { false }

    /** ينزّل صورة مادة رُفعت من جهاز آخر (رابط عام) ويحفظها محلياً. يُستدعى من خيط خلفي. */
    fun pull(ctx: Context, id: String, base: String, ver: Long): Boolean = try {
        val c = java.net.URL(base + id.replace(Regex("[^A-Za-z0-9_-]"), "_") + ".jpg?v=" + ver).openConnection() as java.net.HttpURLConnection
        c.connectTimeout = 15000; c.readTimeout = 30000
        val bmp = if (c.responseCode in 200..299) c.inputStream.use { BitmapFactory.decodeStream(it) } else null
        if (bmp != null) { save(ctx, id, bmp); ImgSync.down++; true } else { ImgSync.fail++; false }
    } catch (e: Throwable) { ImgSync.fail++; false }

    fun delete(ctx: Context, id: String) { file(ctx, id).delete(); cache.remove(id); thumbs.remove(id) }
    fun count(ctx: Context) = dir(ctx).listFiles()?.size ?: 0
}

/** رفع صورة المادة: إلى Cloudflare الخاص بالمحل إن كان مربوطاً، وإلا إلى مخزن سحابة المحل. يرجع null عند النجاح أو عند عدم التفعيل، وإلا نص الخطأ. */
object R2Upload {
    suspend fun upload(ctx: Context, s: Session, pid: String): String? {
        if (!ImgSync.on) return null
        val e = uploadRaw(ctx, s, pid)
        if (e != null) ImgSync.fail++ else ImgSync.up++
        return e
    }

    private suspend fun uploadRaw(ctx: Context, s: Session, pid: String): String? = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        try {
            if (s.pwHash.isEmpty()) return@withContext null
            val data = LocalImages.bytes(ctx, pid) ?: return@withContext null
            val main = CloudCfg.MAIN
            val (code, txt) = Cloud.postJsonText(main.url + "/functions/v1/r2-media", main.key,
                org.json.JSONObject().put("action", "sign_put").put("uid", s.uid).put("passwordHash", s.pwHash).put("pid", pid.replace(Regex("[^A-Za-z0-9_-]"), "_")))
            val r2Json = if (code in 200..299) org.json.JSONObject(txt) else null
            val r2Url = r2Json?.optString("url") ?: ""
            val name = pid.replace(Regex("[^A-Za-z0-9_-]"), "_") + ".jpg"
            // غير مربوط بـ Cloudflare: يُرفع إلى مخزن سحابة المحل (تنزل الصور عند الضغط في فاحص الأسعار)
            val cloud = s.cloud
            val url = if (r2Url.isNotEmpty()) r2Url else if (cloud != null) "${cloud.url}/storage/v1/object/pimg/$name" else return@withContext null
            val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
            try {
                c.requestMethod = if (r2Url.isNotEmpty()) "PUT" else "POST"; c.doOutput = true; c.connectTimeout = 15000; c.readTimeout = 60000
                c.setRequestProperty("Content-Type", "image/jpeg")
                if (r2Url.isEmpty() && cloud != null) {
                    c.setRequestProperty("apikey", cloud.key); c.setRequestProperty("Authorization", "Bearer ${ShopTokens.bearer(cloud)}"); c.setRequestProperty("x-upsert", "true"); c.setRequestProperty("Cache-Control", "max-age=31536000")
                }
                c.outputStream.use { it.write(data) }
                if (c.responseCode in 200..299) {
                    // نسجّل الصورة في إعدادات المحل ليراها فاحص الأسعار وبقية التطبيقات
                    val base = if (r2Url.isNotEmpty()) (r2Json?.optString("publicBase") ?: "") else "${cloud!!.url}/storage/v1/object/public/pimg/"
                    if (base.isNotEmpty()) try {
                        val tx = Tx(s).init(); val st = tx.settings()
                        val m = st.optJSONObject("cloudImgMap") ?: JSONObject().also { st.put("cloudImgMap", it) }
                        m.put(pid, System.currentTimeMillis()); st.put("cloudImgBase", base)
                        tx.settingsChanged(); tx.commit()
                    } catch (e: Exception) { return@withContext "رُفعت الصورة لكن تعذر تسجيلها في إعدادات المحل." }
                    null
                } else "تعذر رفع الصورة (${c.responseCode})"
            } finally { c.disconnect() }
        } catch (e: Exception) { "تعذر رفع الصورة، تحقق من الاتصال." }
    }
}
