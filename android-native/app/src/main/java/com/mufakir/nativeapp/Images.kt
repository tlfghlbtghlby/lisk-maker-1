package com.mufakir.nativeapp

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.File

/** صور المواد المحلية: مصغّرات JPEG داخل مجلد التطبيق، باسم معرّف المادة. */
object LocalImages {
    private val cache = HashMap<String, Bitmap?>()
    private fun dir(ctx: Context) = File(ctx.filesDir, "product_images").apply { mkdirs() }
    private fun file(ctx: Context, id: String) = File(dir(ctx), id.replace(Regex("[^A-Za-z0-9_-]"), "_") + ".jpg")

    fun get(ctx: Context, id: String): Bitmap? {
        if (id.isEmpty()) return null
        return cache.getOrPut(id) { file(ctx, id).takeIf { it.exists() }?.let { BitmapFactory.decodeFile(it.path) } }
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
        cache.remove(id)
    }

    fun saveFromUri(ctx: Context, id: String, uri: Uri): Boolean = try {
        val bmp = ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }
        if (bmp != null) { save(ctx, id, bmp); true } else false
    } catch (e: Exception) { false }

    fun delete(ctx: Context, id: String) { file(ctx, id).delete(); cache.remove(id) }
    fun count(ctx: Context) = dir(ctx).listFiles()?.size ?: 0
}

/** رفع صورة المادة إلى مخزن صور المحل الخاص (Cloudflare) إن كان مفعّلاً له. يرجع null عند النجاح أو عند عدم التفعيل، وإلا نص الخطأ. */
object R2Upload {
    suspend fun upload(ctx: Context, s: Session, pid: String): String? = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        try {
            if (s.pwHash.isEmpty()) return@withContext null
            val data = LocalImages.bytes(ctx, pid) ?: return@withContext null
            val main = CloudCfg.MAIN
            val (code, txt) = Cloud.postJsonText(main.url + "/functions/v1/r2-media", main.key,
                org.json.JSONObject().put("action", "sign_put").put("uid", s.uid).put("passwordHash", s.pwHash).put("pid", pid.replace(Regex("[^A-Za-z0-9_-]"), "_")))
            if (code !in 200..299) return@withContext null // غير مفعّل لهذا المحل: تبقى الصورة على الجهاز
            val url = org.json.JSONObject(txt).optString("url")
            if (url.isEmpty()) return@withContext null
            val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
            try {
                c.requestMethod = "PUT"; c.doOutput = true; c.connectTimeout = 15000; c.readTimeout = 60000
                c.setRequestProperty("Content-Type", "image/jpeg")
                c.outputStream.use { it.write(data) }
                if (c.responseCode in 200..299) null else "تعذر رفع الصورة (${c.responseCode})"
            } finally { c.disconnect() }
        } catch (e: Exception) { "تعذر رفع الصورة، تحقق من الاتصال." }
    }
}
