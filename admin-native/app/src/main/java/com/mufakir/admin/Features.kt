package com.mufakir.admin

import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** الميزات التي يتحكم بها المدير: المفتاح، الاسم، والقيمة الافتراضية عند غياب الحقل. */
data class Feat(val key: String, val label: String, val defaultOn: Boolean = true)

val FEATURES = listOf(
    Feat("enableShifts", "الشفتات"),
    Feat("enableSessions", "الجلسات النشطة"),
    Feat("enableSalesReps", "نظام المندوبين والأرباح", false),
    Feat("enableSupervisor", "جلسة المشرف"),
    Feat("enableEmployee", "جلسة الموظف"),
    Feat("enableCustomerPriceChecker", "قارئ أسعار الزبائن"),
    Feat("enableTelegram", "التليجرام"),
    Feat("enableModernDesign", "التصميم الحديث"),
    Feat("enableWholesalePrice", "سعر الجملة"),
    Feat("enableSpecialPrice", "السعر الخاص"),
    Feat("enableAccounting", "خانة المحاسبة"),
    Feat("enableStaff", "الموظفون وحضورهم"),
    Feat("enableCheckerPlus", "قارئ الأسعار المتقدم", false),
    Feat("enableImageAutoLoad", "تنزيل صور القارئ تلقائياً (بدل الضغط)", false),
    Feat("enableR2Images", "تخزين صور القارئ على Cloudflare R2", false),
)

object Dates {
    private val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
    private val isoIn = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
    private val local = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US)

    fun toIso(ms: Long): String = synchronized(iso) { iso.format(Date(ms)) }
    fun parseIso(s: String?): Long = try {
        if (s.isNullOrEmpty()) 0L else synchronized(isoIn) { isoIn.parse(s.take(19))?.time ?: 0L }
    } catch (e: Exception) { 0L }
    fun show(ms: Long): String = if (ms <= 0) "" else synchronized(local) { local.format(Date(ms)) }
    /** من نص محلي "yyyy-MM-dd HH:mm" إلى ملّي ثانية، أو null إن كان غير صالح */
    fun parseLocal(s: String): Long? = try {
        val t = s.trim()
        if (t.isEmpty()) null else synchronized(local) { local.isLenient = false; local.parse(t)?.time }
    } catch (e: Exception) { null }
}

fun JSONObject.featureOn(f: Feat): Boolean = if (has(f.key)) optBoolean(f.key, f.defaultOn) else f.defaultOn
