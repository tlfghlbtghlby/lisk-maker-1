package com.mufakir.admin

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** يحفظ مفتاح الإدارة مشفّراً بمفتاح لا يخرج من Android Keystore. */
object Vault {
    private const val ALIAS = "mufakir_admin_key_v1"
    private const val P = "mufakir_admin_vault"

    private fun secret(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return g.generateKey()
    }

    fun save(ctx: Context, plain: String) {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, secret())
        val ct = c.doFinal(plain.toByteArray(Charsets.UTF_8))
        val v = Base64.encodeToString(c.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP)
        ctx.getSharedPreferences(P, Context.MODE_PRIVATE).edit().putString("k", v).apply()
    }

    fun load(ctx: Context): String? {
        val v = ctx.getSharedPreferences(P, Context.MODE_PRIVATE).getString("k", null) ?: return null
        return try {
            val parts = v.split(":")
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
            String(c.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8)
        } catch (e: Exception) { null }
    }

    fun clear(ctx: Context) { ctx.getSharedPreferences(P, Context.MODE_PRIVATE).edit().clear().apply() }

    // قفل التطبيق بالبصمة (اختياري)
    fun lockOn(ctx: Context) = ctx.getSharedPreferences(P, Context.MODE_PRIVATE).getBoolean("lock", false)
    fun setLock(ctx: Context, on: Boolean) { ctx.getSharedPreferences(P, Context.MODE_PRIVATE).edit().putBoolean("lock", on).apply() }
}
