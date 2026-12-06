package com.mufakir.nativeapp

import android.content.Context
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/** الأنماط الثلاثة؛ يبدّل المستخدم بينها من «المزيد ← المظهر» ويُحفظ اختياره. */
enum class AppTheme(val id: String, val label: String, val hint: String) {
    EMERALD("emerald", "زمردي فاتح", "Material 3 بأخضر المتجر"),
    GOLD("gold", "داكن أنيق", "خلفية سوداء ولمسة ذهبية"),
    INDIGO("indigo", "نيلي عصري", "رأس أزرق وبطاقات كبيرة");

    companion object {
        fun from(id: String?): AppTheme = values().firstOrNull { it.id == id } ?: EMERALD
    }
}

object Prefs {
    private const val FILE = "ui"
    fun loadTheme(ctx: Context): AppTheme =
        AppTheme.from(ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString("theme", null))

    fun saveTheme(ctx: Context, t: AppTheme) {
        ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString("theme", t.id).apply()
    }
}

private val Emerald: ColorScheme = lightColorScheme(
    primary = Color(0xFF0B7A4B), onPrimary = Color.White,
    primaryContainer = Color(0xFFC9ECD7), onPrimaryContainer = Color(0xFF0B5C39),
    secondaryContainer = Color(0xFFFFE3B8), onSecondaryContainer = Color(0xFF8A4B00),
    tertiaryContainer = Color(0xFFD6E4FF), onTertiaryContainer = Color(0xFF1D3F8C),
    errorContainer = Color(0xFFFFE9E6), onErrorContainer = Color(0xFF8C1D14),
    background = Color(0xFFF4FAF6), onBackground = Color(0xFF14231B),
    surface = Color(0xFFFFFFFF), onSurface = Color(0xFF14231B),
    surfaceVariant = Color(0xFFE1EFE6), onSurfaceVariant = Color(0xFF4A6455),
    outline = Color(0xFFB7CDBE),
)

private val Gold: ColorScheme = darkColorScheme(
    primary = Color(0xFFF2B84B), onPrimary = Color(0xFF1A1304),
    primaryContainer = Color(0xFF3D3016), onPrimaryContainer = Color(0xFFF2B84B),
    secondaryContainer = Color(0xFF1F3D2B), onSecondaryContainer = Color(0xFF7FE0A5),
    tertiaryContainer = Color(0xFF1F2640), onTertiaryContainer = Color(0xFFA9B8FF),
    errorContainer = Color(0xFF3A1C19), onErrorContainer = Color(0xFFFFA59C),
    background = Color(0xFF0D1117), onBackground = Color(0xFFEEF1F5),
    surface = Color(0xFF161C25), onSurface = Color(0xFFEEF1F5),
    surfaceVariant = Color(0xFF232B36), onSurfaceVariant = Color(0xFF9AA4B2),
    outline = Color(0xFF2A323D),
)

private val Indigo: ColorScheme = lightColorScheme(
    primary = Color(0xFF3B3FD8), onPrimary = Color.White,
    primaryContainer = Color(0xFFE4E5FF), onPrimaryContainer = Color(0xFF3B3FD8),
    secondaryContainer = Color(0xFFFFE9D2), onSecondaryContainer = Color(0xFFC25A00),
    tertiaryContainer = Color(0xFFD9F3E6), onTertiaryContainer = Color(0xFF0B7A4B),
    errorContainer = Color(0xFFFDE0EC), onErrorContainer = Color(0xFFB01F5C),
    background = Color(0xFFF6F7FB), onBackground = Color(0xFF171A2B),
    surface = Color(0xFFFFFFFF), onSurface = Color(0xFF171A2B),
    surfaceVariant = Color(0xFFECEEF6), onSurfaceVariant = Color(0xFF6B7090),
    outline = Color(0xFFD5D8E8),
)

fun AppTheme.isDark(): Boolean = this == AppTheme.GOLD

@Composable
fun MufakirTheme(theme: AppTheme, content: @Composable () -> Unit) {
    val scheme = when (theme) {
        AppTheme.EMERALD -> Emerald
        AppTheme.GOLD -> Gold
        AppTheme.INDIGO -> Indigo
    }
    MaterialTheme(colorScheme = scheme, content = content)
}
