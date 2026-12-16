package com.mufakir.staff

import android.Manifest
import android.os.Bundle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

class MainActivity : ComponentActivity() {
    private lateinit var model: Model
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        model = Model(applicationContext, Store(applicationContext))
        model.applyShare()
        setContent {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                MaterialTheme { Surface(Modifier.fillMaxSize()) { if (model.active) PunchScreen(model) else SetupScreen(model) } }
            }
        }
    }
    override fun onResume() { super.onResume(); if (::model.isInitialized) model.resumed() }
    override fun onDestroy() { if (::model.isInitialized) model.close(); super.onDestroy() }
}

@Composable
fun SetupScreen(m: Model) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var key by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("تسجيل الموظفين", fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Text("لربط هذا الجهاز: أنشئ مفتاحاً من برنامجك الرئيسي (صفحة سجل الحضور)، ثم الصقه هنا أو امسح رمزه. تفعل هذا مرة واحدة فقط.", fontSize = 14.sp)
        OutlinedTextField(key, { key = it }, label = { Text("مفتاح الربط") }, minLines = 3, modifier = Modifier.fillMaxWidth())
        OutlinedButton(onClick = {
            try {
                val opts = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
                GmsBarcodeScanning.getClient(ctx, opts).startScan()
                    .addOnSuccessListener { b -> key = b.rawValue ?: key }
                    .addOnFailureListener { err = "تعذّر المسح، الصق المفتاح يدوياً" }
            } catch (e: Exception) { err = "تعذّر تشغيل الماسح، الصق المفتاح يدوياً" }
        }, modifier = Modifier.fillMaxWidth()) { Text("مسح رمز QR") }
        OutlinedTextField(pin, { pin = it.filter { c -> c.isDigit() }.take(8) }, label = { Text("رمز المدير (4 أرقام على الأقل) لفك الربط لاحقاً") },
            singleLine = true, visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword), modifier = Modifier.fillMaxWidth())
        if (err != null) Text(err!!, color = Color(0xFFB00020), fontSize = 14.sp)
        m.msg?.let { Text(it, color = if (m.msgOk) Color(0xFF0B7A4B) else Color(0xFFB00020), fontSize = 14.sp) }
        Button(enabled = !busy && key.isNotBlank(), onClick = {
            busy = true; err = null
            scope.launch { err = m.link(key, pin); busy = false }
        }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text(if (busy) "جارٍ الربط…" else "ربط الجهاز", fontSize = 18.sp) }
        OutlinedButton(enabled = !busy, onClick = { err = m.useLocal(pin) }, modifier = Modifier.fillMaxWidth()) { Text("استخدام التطبيق بدون ربط") }
        Text("بدون ربط: تُحفظ صور الحضور على هذا الجهاز فقط، ويرسل لك برنامج المفكر المحاسبي الموظفين عبر مشاركة الشبكة (من شاشة المدير).", fontSize = 12.sp)
    }
}

@Composable
fun PunchScreen(m: Model) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf("") }
    var dlg by remember { mutableStateOf(false) }
    var admin by remember { mutableStateOf(false) }
    var face by remember { mutableStateOf(false) }
    var faceReady by remember { mutableStateOf(false) }
    var granted by remember { mutableStateOf(hasCameraPermission(ctx)) }
    var pin by remember { mutableStateOf("") }
    var pinErr by remember { mutableStateOf<String?>(null) }
    val askCam = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it; if (!it) face = false }
    LaunchedEffect(Unit) { if (!granted) askCam.launch(Manifest.permission.CAMERA) }
    val cam = rememberPhotoCam(granted && !face && !admin)
    val view = LocalView.current
    DisposableEffect(Unit) { view.keepScreenOn = true; onDispose { view.keepScreenOn = false } }
    LaunchedEffect(m.linked) {
        if (m.linked) {
            launch { while (true) { delay(3_600_000); m.sync(true) } }   // تحديث القائمة كل ساعة
            while (true) { delay(60_000); if (m.pendingCount > 0) m.flush() } // إعادة إرسال المعلّق فقط عند وجوده
        }
    }
    LaunchedEffect(m.token) { if (m.msg != null) { delay(4000); m.msg = null } }

    if (admin) { AdminScreen(m) { admin = false }; return }

    Column(Modifier.fillMaxSize().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("تسجيل الموظفين", fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = {
                if (face) { face = false; faceReady = false }
                else if (!granted) { m.say("يلزم السماح بالكاميرا للتسجيل بالوجه", false); askCam.launch(Manifest.permission.CAMERA) }
                else if (m.faceCount == 0) m.say("لا توجد بصمات وجوه بعد، أضفها من البرنامج الرئيسي", false)
                else { faceReady = false; face = true }
            }) { Text(if (face) "⏹ إيقاف الوجه" else "🙂 بالوجه") }
            TextButton(onClick = { pin = ""; pinErr = null; dlg = true }) { Text("⚙ المدير") }
        }
        Box(Modifier.fillMaxWidth().height(64.dp), contentAlignment = Alignment.Center) {
            val t = m.msg
            if (t != null) Text(t, color = if (m.msgOk) Color(0xFF0B7A4B) else Color(0xFFB00020), fontSize = 18.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            else if (m.busy) Text("جارٍ التحقق…", fontSize = 16.sp)
            else if (face && !faceReady) Text("جارٍ تجهيز التعرف على الوجه…", fontSize = 16.sp)
            else if (face) Text("انظر إلى الكاميرا", fontSize = 16.sp)
        }
        if (face) {
            FaceView(m, Modifier.fillMaxWidth().weight(1f)) { s -> if (s == "ready") faceReady = true else { face = false; m.say("تعذّر تشغيل الوجه", false) } }
        } else {
            Text(if (code.isEmpty()) "أدخل رمزك" else "•".repeat(code.length), fontSize = 36.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp))
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                val rows = listOf(listOf("1", "2", "3"), listOf("4", "5", "6"), listOf("7", "8", "9"), listOf("⌫", "0", "✓"))
                Column(Modifier.fillMaxWidth().weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (r in rows) Row(Modifier.fillMaxWidth().weight(1f), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        for (k in r) Button(onClick = {
                            when (k) {
                                "⌫" -> code = code.dropLast(1)
                                "✓" -> { val c = code; code = ""; scope.launch { m.punch(c, cam) } }
                                else -> if (code.length < 12) code += k
                            }
                        }, modifier = Modifier.weight(1f).fillMaxSize()) { Text(k, fontSize = 28.sp) }
                    }
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text("عدد الموظفين: ${m.empCount}" + (if (m.pendingCount > 0) " — بانتظار الإرسال: ${m.pendingCount}" else "") + (if (m.local && m.empCount == 0) " — أرسل الموظفين من البرنامج الرئيسي عبر المشاركة" else ""), fontSize = 12.sp)
    }

    if (dlg) AlertDialog(
        onDismissRequest = { dlg = false },
        title = { Text("رمز المدير") },
        text = {
            Column {
                OutlinedTextField(pin, { pin = it.filter { c -> c.isDigit() }.take(8); pinErr = null }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword))
                if (pinErr != null) Text(pinErr!!, color = Color(0xFFB00020), fontSize = 13.sp)
            }
        },
        confirmButton = { TextButton(onClick = { if (m.checkPin(pin)) { dlg = false; face = false; admin = true } else pinErr = if (m.pinLocked()) "محاولات كثيرة، انتظر 10 دقائق" else "الرمز غير صحيح" }) { Text("دخول") } },
        dismissButton = { TextButton(onClick = { dlg = false }) { Text("إلغاء") } },
    )
}

@Composable
fun AdminScreen(m: Model, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val clip = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    var confirmUnlink by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { m.refreshPhotoCount() }
    m.sharePinTick // قراءة لإعادة الرسم عند تغيير الرقم السري
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("إعدادات المدير", fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onClose) { Text("رجوع") }
        }
        Text("الموظفون: ${m.empCount}" + (if (m.faceCount > 0) " (بصمة وجه لـ ${m.faceCount})" else ""), fontSize = 16.sp)
        Text(if (m.linked) "الربط بحسابك: مربوط" + (if (m.pendingCount > 0) " — بانتظار الإرسال: ${m.pendingCount}" else "") else "الربط بحسابك: غير مربوط (التسجيلات صور على هذا الجهاز فقط)", fontSize = 16.sp)
        if (m.linked) {
            Button(onClick = { scope.launch { m.sync(true); m.flush(); m.say("تمت المزامنة", true) } }, modifier = Modifier.fillMaxWidth()) { Text("مزامنة الآن") }
            OutlinedButton(onClick = { confirmUnlink = true }, modifier = Modifier.fillMaxWidth()) { Text("فك ربط الجهاز", color = Color(0xFFB00020)) }
        } else OutlinedButton(onClick = { m.leaveLocal() }, modifier = Modifier.fillMaxWidth()) { Text("ربط الجهاز بحسابك الآن") }
        m.msg?.let { Text(it, color = if (m.msgOk) Color(0xFF0B7A4B) else Color(0xFFB00020), fontSize = 14.sp) }

        Text("مشاركة الصور على الشبكة: " + (if (m.shareOn) "مفعّلة" else "متوقفة"), fontSize = 16.sp, fontWeight = FontWeight.Bold)
        Button(onClick = { m.setShare(!m.shareOn) }, modifier = Modifier.fillMaxWidth()) { Text(if (m.shareOn) "إيقاف المشاركة" else "تشغيل المشاركة") }
        if (m.shareOn) {
            val keys = m.shareKeys()
            if (keys.isEmpty()) Text(if (m.sharePort == 0) "جارٍ تشغيل المشاركة… (تأكد أن الجهاز متصل بشبكة الواي فاي)" else "لا يوجد عنوان شبكة متاح، اتصل بالواي فاي", fontSize = 13.sp)
            else {
                Text("انسخ مفتاح المشاركة وألصقه في برنامج المفكر المحاسبي (على الشبكة نفسها). تعمل المشاركة ما دام هذا التطبيق مفتوحاً.", fontSize = 13.sp)
                for (k in keys) Text(k, fontSize = 12.sp, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { clip.setText(AnnotatedString(keys[0])); copied = true }) { Text(if (copied) "تم النسخ" else "نسخ المفتاح") }
                    OutlinedButton(onClick = { m.regenPin(); copied = false }) { Text("رقم سري جديد") }
                }
            }
        }
        Text("الصور المحفوظة على هذا الجهاز: ${m.photoCount}", fontSize = 14.sp)
        Text("مكانها: ${m.photosPath()}", fontSize = 11.sp)
    }
    if (confirmUnlink) AlertDialog(
        onDismissRequest = { confirmUnlink = false },
        title = { Text("فك الربط؟") },
        text = { Text("لن يرسل هذا الجهاز الحضور إلى حسابك حتى تربطه من جديد، وستُمسح قائمة الموظفين والتسجيلات التي لم تُرسل بعد من هذا الجهاز.") },
        confirmButton = { TextButton(onClick = { confirmUnlink = false; m.unlink() }) { Text("فك الربط", color = Color(0xFFB00020)) } },
        dismissButton = { TextButton(onClick = { confirmUnlink = false }) { Text("إلغاء") } },
    )
}
