package com.mufakir.nativeapp

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Badge
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class Announcement(val id: String, val title: String, val body: String, val at: String)

/** إشعارات الإدارة للعملاء: قراءة فقط من السحابة، مرة عند الفتح ومرة عند فتح الجرس (بلا استعلام دوري). */
object Announcements {
    private const val CH = "announcements"
    private const val PREF = "announcements"
    private var lastFetch = 0L

    fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(NotificationChannel(CH, "إشعارات المفكر", NotificationManager.IMPORTANCE_DEFAULT))
    }

    fun canNotify(ctx: Context) = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun seen(ctx: Context): Set<String> = ctx.getSharedPreferences(PREF, 0).getStringSet("seen", emptySet()) ?: emptySet()
    fun unread(ctx: Context, list: List<Announcement>) = list.count { it.id !in seen(ctx) }
    fun markSeen(ctx: Context, list: List<Announcement>) {
        ctx.getSharedPreferences(PREF, 0).edit().putStringSet("seen", (seen(ctx) + list.map { it.id }).toList().takeLast(100).toSet()).apply()
    }

    /** يجلب القائمة؛ ويُظهر إشعار نظام لما وصل جديداً (بعد أول فتح). null = لم يُجلب شيء (فاصل دقيقة أو فشل). */
    suspend fun fetch(ctx: Context, force: Boolean = false): List<Announcement>? = withContext(Dispatchers.IO) {
        if (!force && System.currentTimeMillis() - lastFetch < 60_000) return@withContext null
        lastFetch = System.currentTimeMillis()
        try {
            val c = URL(CloudCfg.MAIN.url + "/rest/v1/system_settings?id=eq.global_config&select=announcements").openConnection() as HttpURLConnection
            try {
                c.connectTimeout = 15000; c.readTimeout = 15000
                c.setRequestProperty("apikey", CloudCfg.MAIN.key); c.setRequestProperty("Authorization", "Bearer " + CloudCfg.MAIN.key)
                if (c.responseCode != 200) return@withContext null
                val arr = org.json.JSONArray(c.inputStream.bufferedReader().readText()).optJSONObject(0)?.optJSONArray("announcements") ?: return@withContext null
                val list = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.mapNotNull { j: JSONObject ->
                    val id = j.optString("id"); val t = j.optString("title")
                    if (id.isEmpty() || t.isEmpty()) null else Announcement(id, t.take(80), j.optString("body").take(600), j.optString("at"))
                }.sortedByDescending { it.at }
                val first = !ctx.getSharedPreferences(PREF, 0).contains("seen")
                if (!first && canNotify(ctx)) {
                    ensureChannel(ctx)
                    val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    val notified = ctx.getSharedPreferences(PREF, 0).getStringSet("notified", emptySet()) ?: emptySet()
                    list.filter { it.id !in seen(ctx) && it.id !in notified }.take(3).forEach { a ->
                        nm.notify(a.id.hashCode(), NotificationCompat.Builder(ctx, CH).setSmallIcon(android.R.drawable.stat_notify_chat)
                            .setContentTitle(a.title).setContentText(a.body).setStyle(NotificationCompat.BigTextStyle().bigText(a.body)).setAutoCancel(true).build())
                    }
                    ctx.getSharedPreferences(PREF, 0).edit().putStringSet("notified", (notified + list.map { it.id }).toList().takeLast(100).toSet()).apply()
                }
                if (first) markSeenInitial(ctx, list)
                list
            } finally { c.disconnect() }
        } catch (e: Exception) { null }
    }

    /** أول تشغيل: ما سبق وجوده لا يُعدّ «جديداً» ولا يُرسل له إشعار. */
    private fun markSeenInitial(ctx: Context, list: List<Announcement>) = markSeen(ctx, list)
}

@Composable
fun AnnouncementsBell(modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<List<Announcement>>(emptyList()) }
    var open by remember { mutableStateOf(false) }
    var tick by remember { mutableStateOf(0) }
    val perm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(Unit) {
        Announcements.ensureChannel(ctx)
        PushService.subscribe()
        if (Build.VERSION.SDK_INT >= 33 && !Announcements.canNotify(ctx)) perm.launch(Manifest.permission.POST_NOTIFICATIONS)
        Announcements.fetch(ctx)?.let { list = it }
    }
    val unread = remember(list, tick) { Announcements.unread(ctx, list) }
    IconButton(onClick = {
        open = true
        scope.launch { Announcements.fetch(ctx)?.let { list = it }; Announcements.markSeen(ctx, list); tick++ }
    }, modifier = modifier) {
        BadgedBox(badge = { if (unread > 0) Badge { Text(if (unread > 9) "9+" else "$unread") } }) {
            Icon(Icons.Filled.Notifications, contentDescription = "الإشعارات")
        }
    }
    if (open) {
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Text("الإشعارات") },
            text = {
                Column(Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState())) {
                    if (list.isEmpty()) Text("لا توجد إشعارات حالياً")
                    list.forEach { a ->
                        Text(a.title, fontWeight = FontWeight.Bold, fontSize = 14.sp, modifier = Modifier.padding(top = 8.dp))
                        if (a.body.isNotEmpty()) Text(a.body, fontSize = 12.sp, modifier = Modifier.fillMaxWidth())
                    }
                }
            },
            confirmButton = { TextButton(onClick = { open = false }) { Text("إغلاق") } },
        )
    }
}
