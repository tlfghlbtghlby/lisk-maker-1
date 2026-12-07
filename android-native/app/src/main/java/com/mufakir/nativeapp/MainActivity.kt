package com.mufakir.nativeapp

import android.graphics.Color as AColor
import android.os.Bundle
import kotlinx.coroutines.launch
import androidx.fragment.app.FragmentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection

class MainActivity : FragmentActivity() {
    private var locked by androidx.compose.runtime.mutableStateOf(false)
    private var stoppedAt = 0L

    override fun onStop() { super.onStop(); stoppedAt = System.currentTimeMillis() }
    override fun onStart() {
        super.onStart()
        // عند العودة بعد أكثر من 30 ثانية نقفل من جديد إن كان القفل مفعّلاً
        if (stoppedAt > 0 && System.currentTimeMillis() - stoppedAt > 30_000 && AppLock.enabled(this)) locked = true
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        locked = AppLock.enabled(this) && SessionStore.load(this) != null
        setContent {
            var theme by remember { mutableStateOf(Prefs.loadTheme(this)) }
            SideEffect { enableEdgeToEdge(
                statusBarStyle = if (theme.isDark()) SystemBarStyle.dark(AColor.TRANSPARENT) else SystemBarStyle.light(AColor.TRANSPARENT, AColor.TRANSPARENT),
                navigationBarStyle = if (theme.isDark()) SystemBarStyle.dark(AColor.TRANSPARENT) else SystemBarStyle.light(AColor.TRANSPARENT, AColor.TRANSPARENT),
            ) }
            // التطبيق عربي بالكامل: الاتجاه من اليمين لليسار دائماً
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                MufakirTheme(theme) {
                    var session by remember { mutableStateOf(SessionStore.load(this)) }
                    val s = session
                    if (s != null && locked) {
                        LockScreen(this, onUnlocked = { locked = false })
                    } else if (s == null) {
                        LoginScreen(onLoggedIn = { SessionStore.save(this, it); session = it })
                    } else {
                        AppRoot(
                            session = s, theme = theme,
                            onTheme = { theme = it; Prefs.saveTheme(this, it) },
                            onLogout = {
                                val old = s
                                SessionStore.clear(this); session = null
                                kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch { SessionRepo.remove(applicationContext, old) }
                            },
                        )
                    }
                }
            }
        }
    }
}
