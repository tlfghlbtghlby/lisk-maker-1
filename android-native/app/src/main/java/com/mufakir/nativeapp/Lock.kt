package com.mufakir.nativeapp

import android.content.Context
import android.os.Build
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Fingerprint
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

/** قفل التطبيق بالبصمة/قفل الشاشة (اختياري من المزيد). البصمة يتحقق منها النظام نفسه ولا يصلنا أي بيان بيومتري. */
object AppLock {
    private const val P = "mufakir_lock"
    fun enabled(ctx: Context) = ctx.getSharedPreferences(P, Context.MODE_PRIVATE).getBoolean("on", false)
    fun setEnabled(ctx: Context, v: Boolean) { ctx.getSharedPreferences(P, Context.MODE_PRIVATE).edit().putBoolean("on", v).apply() }

    private fun authenticators(): Int =
        if (Build.VERSION.SDK_INT >= 30) BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        else BiometricManager.Authenticators.BIOMETRIC_WEAK

    fun available(ctx: Context): Boolean =
        BiometricManager.from(ctx).canAuthenticate(authenticators()) == BiometricManager.BIOMETRIC_SUCCESS

    fun prompt(act: FragmentActivity, title: String, onOk: () -> Unit, onFail: (String) -> Unit = {}) {
        val cb = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { onOk() }
            override fun onAuthenticationError(code: Int, msg: CharSequence) { onFail(msg.toString()) }
        }
        val bp = BiometricPrompt(act, ContextCompat.getMainExecutor(act), cb)
        val b = BiometricPrompt.PromptInfo.Builder().setTitle(title).setAllowedAuthenticators(authenticators())
        if (Build.VERSION.SDK_INT < 30) b.setNegativeButtonText("إلغاء")
        bp.authenticate(b.build())
    }
}

@Composable
fun LockScreen(act: FragmentActivity, onUnlocked: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    var err by remember { mutableStateOf<String?>(null) }
    fun ask() { AppLock.prompt(act, "افتح المفكر المحاسبي", onUnlocked, { err = it }) }
    LaunchedEffect(Unit) { ask() }
    Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Icon(Icons.Filled.Fingerprint, null, tint = cs.primary, modifier = Modifier.height(72.dp))
        Spacer(Modifier.height(12.dp))
        Text("التطبيق مقفل", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        err?.let { Spacer(Modifier.height(6.dp)); Text(it, fontSize = 12.sp, color = cs.error) }
        Spacer(Modifier.height(16.dp))
        Button(onClick = { err = null; ask() }) { Text("فتح بالبصمة") }
    }
}
