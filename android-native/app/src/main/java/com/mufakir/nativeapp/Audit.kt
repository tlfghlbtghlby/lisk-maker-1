package com.mufakir.nativeapp

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * سجل التدقيق: كل عملية حساسة صف مستقل في سحابة المحل الخاصة (collection=audit) بنفس صيغة تطبيق الويب،
 * فيراه المدير في الويب مع اسم الجهاز. يُحذف ما مضى عليه أكثر من 7 أيام. (لا يُكتب في الرئيسية لأنها مقفولة.)
 */
object Audit {
    private var appCtx: Context? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    /** من يعمل الآن (الأدمن/المشرف: اسم/الموظف) — تضبطه الشاشة الرئيسية عند تغيّر الجلسة. */
    @Volatile var actor: String = "—"
    private const val KEEP_DAYS = 7

    fun init(ctx: Context) { appCtx = ctx.applicationContext }

    private fun iso(ms: Long) = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(ms))

    fun log(s: Session, action: String, detail: String) {
        val cfg = s.cloud ?: return
        val ctx = appCtx ?: return
        val now = System.currentTimeMillis()
        val t = iso(now)
        val dev = SessionRepo.deviceId(ctx)
        val data = JSONObject().put("t", t).put("who", actor).put("action", action)
            .put("detail", detail.take(300)).put("d", dev).put("p", "android")
        val id = "a_${t}_${dev.takeLast(6)}${(100..999).random()}"
        scope.launch { try { Cloud.upsertDoc(cfg, "audit", id, data) } catch (e: Exception) { /* السجل لا يعطّل العملية */ } }
    }

    /** حذف القيود الأقدم من 7 أيام (مرة كل يوم). */
    fun prune(s: Session) {
        val cfg = s.cloud ?: return
        val ctx = appCtx ?: return
        val sp = ctx.getSharedPreferences("mufakir_audit", Context.MODE_PRIVATE)
        val day = iso(System.currentTimeMillis()).take(10)
        if (sp.getString("pruned", "") == day) return
        scope.launch {
            try {
                Cloud.deleteWhere(cfg, "audit", "a_" + iso(System.currentTimeMillis() - KEEP_DAYS * 86400000L))
                sp.edit().putString("pruned", day).apply()
            } catch (e: Exception) { }
        }
    }
}
