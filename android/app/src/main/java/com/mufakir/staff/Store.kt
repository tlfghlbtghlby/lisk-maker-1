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

class Emp(val id: String, val name: String, val salt: String, val hash: String, val shiftStart: String, val graceMin: Int)

/** كل ما يُحفظ على الجهاز: المفتاح مشفّر بمفتاح أندرويد (Keystore)، والقائمة والطابور بلا صور ولا رموز صريحة. */
class Store(ctx: Context) {
    private val sp = ctx.getSharedPreferences("staff", Context.MODE_PRIVATE)
    private val empFile = File(ctx.filesDir, "employees.json")

    private fun aesKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey("staff_key", null) as? SecretKey)?.let { return it }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(KeyGenParameterSpec.Builder("staff_key", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        return g.generateKey()
    }

    fun saveKey(k: String): Boolean = try {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, aesKey())
        val enc = c.doFinal(k.toByteArray(Charsets.UTF_8))
        sp.edit().putString("key", Base64.encodeToString(c.iv + enc, Base64.NO_WRAP)).apply()
        true
    } catch (e: Exception) { false }

    fun loadKey(): Key? = try {
        val raw = Base64.decode(sp.getString("key", null) ?: "", Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, aesKey(), GCMParameterSpec(128, raw, 0, 12))
        Api.parse(String(c.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8))
    } catch (e: Exception) { null }

    fun linked() = sp.contains("key")

    /** فك الربط: يمسح المفتاح والقائمة والطابور وحالة اليوم (رمز المدير يبقى حتى إعادة الربط). */
    fun unlink() {
        sp.edit().remove("key").remove("emp_at").remove("pending").remove("today").remove("pin_salt").remove("pin_hash").apply()
        empFile.delete()
    }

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
            Emp(o.optString("id"), o.optString("name"), o.optString("salt"), o.optString("hash"), o.optString("shiftStart"), o.optInt("graceMin", 0))
        }
    } catch (e: Exception) { emptyList() }
    fun saveEmps(list: JSONArray, at: String) {
        val slim = JSONArray()
        for (i in 0 until list.length()) {
            val o = list.optJSONObject(i) ?: continue
            slim.put(JSONObject().put("id", o.optString("id")).put("name", o.optString("name")).put("salt", o.optString("salt")).put("hash", o.optString("hash"))
                .put("alg", o.optString("alg")).put("shiftStart", o.optString("shiftStart")).put("graceMin", o.optInt("graceMin", 0)))
        }
        empFile.writeText(slim.toString())
        sp.edit().putString("emp_at", at).apply()
    }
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
