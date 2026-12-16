package com.mufakir.staff

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class Emp(val id: String, val name: String, val ref: Long, val salt: String, val hash: String, val shiftStart: String, val graceMin: Int)

/** كل ما يُحفظ على الجهاز: المفتاح مشفّر بمفتاح أندرويد (Keystore)، والقائمة والطابور بلا صور ولا رموز صريحة. */
class Store(ctx: Context) {
    private val sp = ctx.getSharedPreferences("staff", Context.MODE_PRIVATE)
    private val empFile = File(ctx.filesDir, "employees.json")
    private val faceFile = File(ctx.filesDir, "faces.json") // بصمات الوجوه (قوالب بيومترية) داخل التطبيق فقط
    /** مجلد الصور: خاص بالتطبيق، لا يصل إليه تطبيق آخر، ويُقرأ عبر مشاركة الشبكة. */
    val photos = PhotoDir(File(ctx.getExternalFilesDir(null) ?: ctx.filesDir, "تسجيل الموظفين"))

    private fun aesKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey("staff_key", null) as? SecretKey)?.let { return it }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(KeyGenParameterSpec.Builder("staff_key", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        return g.generateKey()
    }

    private fun enc(plain: ByteArray): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, aesKey())
        return Base64.encodeToString(c.iv + c.doFinal(plain), Base64.NO_WRAP)
    }
    private fun dec(s: String?): ByteArray? = try {
        val raw = Base64.decode(s ?: "", Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, aesKey(), GCMParameterSpec(128, raw, 0, 12))
        c.doFinal(raw, 12, raw.size - 12)
    } catch (e: Exception) { null }

    fun saveKey(k: String): Boolean = try { sp.edit().putString("key", enc(k.toByteArray(Charsets.UTF_8))).apply(); true } catch (e: Exception) { false }
    fun loadKey(): Key? = dec(sp.getString("key", null))?.let { Api.parse(String(it, Charsets.UTF_8)) }

    fun linked() = sp.contains("key")

    /** وضع «بدون ربط»: الموظفون يصلون من البرنامج الرئيسي عبر المشاركة، والتسجيلات صور محلية فقط. */
    var local: Boolean
        get() = sp.getBoolean("local", false)
        set(v) { sp.edit().putBoolean("local", v).apply() }

    /** فك الربط: يمسح المفتاح والقائمة والبصمات والطابور وحالة اليوم، ويوقف المشاركة (الصور تبقى). */
    fun unlink() {
        sp.edit().remove("key").remove("emp_at").remove("pending").remove("today").remove("pin_salt").remove("pin_hash").remove("local")
            .remove("share_on").remove("share_pin").apply()
        empFile.delete(); faceFile.delete()
    }

    // مشاركة الشبكة: تعمل بعد أن يشغّلها المدير، برقم سري من 6 أرقام وشهادة تُولَّد مرة واحدة (مشفّرة بمفتاح الجهاز)
    var shareOn: Boolean
        get() = sp.getBoolean("share_on", false)
        set(v) { sp.edit().putBoolean("share_on", v).apply() }
    var sharePin: String
        get() = sp.getString("share_pin", "") ?: ""
        set(v) { sp.edit().putString("share_pin", v).apply() }
    fun certP12(): ByteArray? = dec(sp.getString("share_cert", null))
    fun saveCertP12(b: ByteArray) { sp.edit().putString("share_cert", enc(b)).apply() }

    // رمز المدير: يُطلب لفك الربط والإعدادات
    fun setPin(pin: String) {
        val salt = Api.hex(ByteArray(8).also { SecureRandom().nextBytes(it) })
        sp.edit().putString("pin_salt", salt).putString("pin_hash", Api.pbkdf2(pin, salt, 20000)).apply()
    }
    fun checkPin(pin: String): Boolean {
        val s = sp.getString("pin_salt", null) ?: return false
        val h = sp.getString("pin_hash", null) ?: return false
        return Api.pbkdf2(pin, s, 20000) == h
    }

    fun emps(): List<Emp> = try {
        val a = JSONArray(empFile.readText())
        (0 until a.length()).mapNotNull { i ->
            val o = a.optJSONObject(i) ?: return@mapNotNull null
            if (o.optString("alg") != "p50k") return@mapNotNull null // رمز بطريقة تجزئة لا يدعمها هذا التطبيق: يُتجاهل
            Emp(o.optString("id"), o.optString("name"), o.optLong("ref", 0), o.optString("salt"), o.optString("hash"), o.optString("shiftStart"), o.optInt("graceMin", 0))
        }
    } catch (e: Exception) { emptyList() }
    fun saveEmps(list: JSONArray, at: String) {
        val slim = JSONArray()
        for (i in 0 until list.length()) {
            val o = list.optJSONObject(i) ?: continue
            slim.put(JSONObject().put("id", o.optString("id")).put("name", Names.safe(o.optString("name"))).put("ref", o.optLong("ref", 0)).put("salt", o.optString("salt")).put("hash", o.optString("hash"))
                .put("alg", o.optString("alg")).put("shiftStart", o.optString("shiftStart")).put("graceMin", o.optInt("graceMin", 0)))
        }
        empFile.writeText(slim.toString())
        sp.edit().putString("emp_at", at).apply()
        val faces = JSONObject()
        for (i in 0 until list.length()) {
            val o = list.optJSONObject(i) ?: continue
            val d = o.optJSONArray("faceDesc") ?: continue
            if (d.length() == 128) faces.put(o.optString("id"), d)
        }
        faceFile.writeText(faces.toString())
    }
    /** موظفون محليون (وضع بلا ربط): استبدال القائمة كاملة كما يفعل برنامج ويندوز. */
    fun saveLocalEmps(arr: JSONArray) { empFile.writeText(arr.toString()); faceFile.delete() }

    fun faces(): Map<String, FloatArray> = try {
        val o = JSONObject(faceFile.readText())
        val m = HashMap<String, FloatArray>()
        for (id in o.keys()) {
            val a = o.optJSONArray(id) ?: continue
            val f = FloatArray(a.length()) { a.optDouble(it, Double.NaN).toFloat() }
            if (Face.good(f)) m[id] = f
        }
        m
    } catch (e: Exception) { emptyMap() }
    fun empAt(): String = sp.getString("emp_at", "") ?: ""

    // طابور التسجيلات التي لم تصل بعد
    fun pending(): JSONArray = try { JSONArray(sp.getString("pending", "[]")) } catch (e: Exception) { JSONArray() }
    fun savePending(a: JSONArray) { sp.edit().putString("pending", a.toString()).apply() }

    // حالة اليوم لكل موظف: وقت الدخول والخروج وآخر تسجيل (لمنع التكرار)؛ تُمسح مع تغيّر التاريخ
    fun today(date: String): JSONObject {
        val o = try { JSONObject(sp.getString("today", "{}")) } catch (e: Exception) { JSONObject() }
        return if (o.optString("date") == date) o else JSONObject().put("date", date).put("map", JSONObject())
    }
    fun saveToday(o: JSONObject) { sp.edit().putString("today", o.toString()).apply() }
}
