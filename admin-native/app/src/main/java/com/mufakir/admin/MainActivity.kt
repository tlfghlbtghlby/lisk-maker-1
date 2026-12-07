package com.mufakir.admin

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

private val Navy = Color(0xFF0D253D)
private val Copper = Color(0xFFD9A273)
private val Scheme = darkColorScheme(
    primary = Copper, onPrimary = Color(0xFF2B1A0B),
    background = Navy, onBackground = Color(0xFFEAF1F8),
    surface = Color(0xFF14304C), onSurface = Color(0xFFEAF1F8),
    surfaceVariant = Color(0xFF1C3C5E), onSurfaceVariant = Color(0xFFB6C6D8),
    primaryContainer = Color(0xFF3A2A1A), onPrimaryContainer = Copper,
    secondary = Color(0xFF6CB8E6), error = Color(0xFFFF8A80),
)

class MainActivity : FragmentActivity() {
    private var unlocked by mutableStateOf(false)

    private fun askBiometric() {
        val bm = BiometricManager.from(this)
        if (bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) != BiometricManager.BIOMETRIC_SUCCESS) {
            unlocked = true // لا بصمة على الجهاز: لا نحبس المدير خارج تطبيقه
            return
        }
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { unlocked = true }
        })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle("المفكر - الإدارة")
                .setSubtitle("أكّد هويتك لفتح التطبيق")
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK)
                .setNegativeButtonText("إلغاء")
                .build()
        )
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        unlocked = !(Vault.lockOn(this) && Vault.load(this) != null)
        if (!unlocked) askBiometric()
        setContent {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                MaterialTheme(colorScheme = Scheme) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        if (unlocked) AdminApp(this@MainActivity) else LockedScreen(onRetry = { askBiometric() })
                    }
                }
            }
        }
    }
}
