package com.mufakir.nativeapp

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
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
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

data class UpdateInfo(val build: Int, val url: String, val notes: String)

/**
 * التحديث: يقرأ آخر نسخة نُشرت (workflow «Publish Release» ← android-native) من مستودع التنزيلات العام.
 * رقم البناء مكتوب في ملاحظات النسخة (build=N) ويُقارَن برقم بناء التطبيق المثبّت (versionCode).
 */
object Updater {
    private const val API = "https://api.github.com/repos/tlfghlbtghlby/POST/releases/tags/android-native-latest"
    private const val ASSET = "AlMufakirNative.apk"

    fun installedBuild(ctx: Context): Int = try {
        PackageInfoCompat.getLongVersionCode(ctx.packageManager.getPackageInfo(ctx.packageName, 0)).toInt()
    } catch (e: Exception) { 0 }

    /** آخر نسخة منشورة (أحدث أو لا). null إن تعذّر الفحص أو لا توجد نسخة منشورة. */
    suspend fun latest(): UpdateInfo? = withContext(Dispatchers.IO) {
        val c = URL(API).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15000; c.readTimeout = 15000
            c.setRequestProperty("Accept", "application/vnd.github+json"); c.setRequestProperty("User-Agent", "AlMufakir-App")
            if (c.responseCode != 200) return@withContext null
            val j = JSONObject(c.inputStream.bufferedReader().readText())
            val body = j.optString("body")
            val build = Regex("build=(\\d+)").find(body)?.groupValues?.get(1)?.toIntOrNull() ?: return@withContext null
            val assets = j.optJSONArray("assets") ?: return@withContext null
            var url = ""
            for (i in 0 until assets.length()) { val a = assets.optJSONObject(i) ?: continue; if (a.optString("name") == ASSET) url = a.optString("browser_download_url") }
            if (url.isEmpty()) null else UpdateInfo(build, url, body)
        } finally { c.disconnect() }
    }

    /** نسخة أحدث من المثبّتة، وإلا null. */
    suspend fun check(ctx: Context): UpdateInfo? = try { latest()?.takeIf { it.build > installedBuild(ctx) } } catch (e: Exception) { null }

    suspend fun download(ctx: Context, info: UpdateInfo, progress: (Int) -> Unit): File = withContext(Dispatchers.IO) {
        val f = File(File(ctx.cacheDir, "share").apply { mkdirs() }, "update.apk")
        val c = URL(info.url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 20000; c.readTimeout = 30000; c.instanceFollowRedirects = true
            c.setRequestProperty("User-Agent", "AlMufakir-App")
            if (c.responseCode != 200) throw CloudException("تعذّر تنزيل التحديث (رمز ${c.responseCode}).")
            val total = c.contentLength.toLong(); var done = 0L; var last = -1
            c.inputStream.use { ins -> f.outputStream().use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = ins.read(buf); if (n < 0) break
                    out.write(buf, 0, n); done += n
                    if (total > 0) { val pct = (done * 100 / total).toInt(); if (pct != last) { last = pct; progress(pct) } }
                }
            } }
        } finally { c.disconnect() }
        if (f.length() < 1_000_000) throw CloudException("الملف المنزَّل غير صالح.")
        f
    }

    /** يفتح مثبّت أندرويد؛ عند أول مرة يطلب السماح بالتثبيت من هذا التطبيق. يرجع false إن لزم السماح أولاً. */
    fun install(ctx: Context, f: File): Boolean {
        if (!ctx.packageManager.canRequestPackageInstalls()) {
            ctx.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return false
        }
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
        ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
        return true
    }
}

/** نافذة «يوجد تحديث» تظهر عند فتح التطبيق إن نُشرت نسخة جديدة. */
@Composable
fun UpdatePrompt(onOpenScreen: () -> Unit) {
    val ctx = LocalContext.current
    var info by remember { mutableStateOf<UpdateInfo?>(null) }
    var dismissed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { info = Updater.check(ctx) }
    val i = info
    if (i != null && !dismissed) AlertDialog(
        onDismissRequest = { dismissed = true },
        title = { Text("يوجد تحديث جديد", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = { Text("نُشرت نسخة أحدث من التطبيق. حدّثه الآن للحصول على آخر الميزات والإصلاحات.", fontSize = 13.sp) },
        confirmButton = { TextButton(onClick = { dismissed = true; onOpenScreen() }) { Text("تحديث الآن") } },
        dismissButton = { TextButton(onClick = { dismissed = true }) { Text("لاحقاً") } },
    )
}

/** شاشة التحديثات: فحص يدوي، تنزيل، وتثبيت. */
@Composable
fun UpdateScreen(onBack: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf("جارٍ الفحص…") }
    var info by remember { mutableStateOf<UpdateInfo?>(null) }
    var busy by remember { mutableStateOf(false) }
    var tick by remember { mutableStateOf(0) }
    val mine = Updater.installedBuild(ctx)
    LaunchedEffect(tick) {
        status = "جارٍ الفحص…"; info = null
        val l = try { Updater.latest() } catch (e: Exception) { status = "تعذّر الفحص. تحقق من الإنترنت."; return@LaunchedEffect }
        if (l == null) status = "لم يُنشر تحديث بعد."
        else if (l.build > mine) { info = l; status = "يوجد تحديث جديد جاهز." } else status = "أنت تستعمل آخر نسخة."
    }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        ToolHeader("التحديثات", onBack)
        Text("رقم بناء نسختك الحالية: $mine", fontSize = 13.sp, color = cs.onSurfaceVariant)
        Text(status, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        if (info != null) Button(modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = {
            busy = true
            scope.launch {
                try {
                    val f = Updater.download(ctx, info!!) { p -> status = "جارٍ التنزيل… $p%" }
                    status = if (Updater.install(ctx, f)) "افتح المثبّت واضغط «تثبيت»." else "اسمح للتطبيق بالتثبيت ثم ارجع واضغط تحديث مرة أخرى."
                } catch (e: Exception) { status = e.msg }
                busy = false
            }
        }) { Text(if (busy) "جارٍ التنزيل…" else "تحديث الآن") }
        TextButton(enabled = !busy, onClick = { tick++ }) { Text("فحص مرة أخرى") }
        Spacer(Modifier.height(4.dp))
        Text("بياناتك محفوظة في السحابة ولا تتأثر بالتحديث.", fontSize = 11.sp, color = cs.onSurfaceVariant)
    }
}
