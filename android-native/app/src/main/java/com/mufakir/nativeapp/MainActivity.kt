package com.mufakir.nativeapp

import android.graphics.Color as AColor
import android.os.Bundle
import androidx.activity.ComponentActivity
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

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
                    if (s == null) {
                        LoginScreen(onLoggedIn = { SessionStore.save(this, it); session = it })
                    } else {
                        AppRoot(
                            session = s, theme = theme,
                            onTheme = { theme = it; Prefs.saveTheme(this, it) },
                            onLogout = { SessionStore.clear(this); session = null },
                        )
                    }
                }
            }
        }
    }
}
