package com.mufakir.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.material3.Checkbox
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.fragment.app.FragmentActivity
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun LockedScreen(onRetry: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text("التطبيق مقفل", fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(16.dp))
        Button(onClick = onRetry) { Text("فتح بالبصمة") }
    }
}

@Composable
fun AdminApp(activity: FragmentActivity) {
    var key by remember { mutableStateOf(Vault.load(activity)) }
    var selected by remember { mutableStateOf<JSONObject?>(null) }
    var creating by remember { mutableStateOf(false) }
    var settings by remember { mutableStateOf(false) }
    var tools by remember { mutableStateOf(false) }
    var reloadTick by remember { mutableStateOf(0) }
    val k = key
    // زر الرجوع: يرجع خطوة، ومن الشاشة الرئيسية «اضغط مرة أخرى للخروج»
    androidx.activity.compose.BackHandler(enabled = !creating && (tools || settings || selected != null)) {
        when { tools -> tools = false; settings -> settings = false; else -> selected = null }
    }
    var lastBack by remember { mutableStateOf(0L) }
    androidx.activity.compose.BackHandler(enabled = !creating && !(tools || settings || selected != null)) {
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) activity.finish()
        else { lastBack = now; android.widget.Toast.makeText(activity, "اضغط مرة أخرى للخروج من التطبيق", android.widget.Toast.LENGTH_SHORT).show() }
    }
    when {
        k == null -> KeyScreen(onSaved = { Vault.save(activity, it); key = it })
        tools -> ToolsScreen(k, onBack = { tools = false })
        settings -> SettingsScreen(activity, onBack = { settings = false }, onForget = { Vault.clear(activity); key = null; settings = false })
        selected != null -> ClientScreen(k, selected!!, onBack = { selected = null }, onChanged = { reloadTick++ })
        else -> ClientsScreen(
            k, reloadTick,
            onOpen = { selected = it }, onCreate = { creating = true }, onSettings = { settings = true }, onTools = { tools = true },
            onBadKey = { Vault.clear(activity); key = null },
        )
    }
    if (creating && k != null) CreateDialog(k, onClose = { creating = false }, onCreated = { creating = false; reloadTick++ })
}

@Composable
fun KeyScreen(onSaved: (String) -> Unit) {
    var key by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(24.dp), verticalArrangement = Arrangement.Center) {
        Text("المفكر المحاسبي - الإدارة", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(8.dp))
        Text("أدخل مفتاح الإدارة مرة واحدة. يُحفظ مشفّراً داخل الجهاز ولا يُرسل إلا إلى خادمك.", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(16.dp))
        SecretField(key, { key = it; err = null }, "مفتاح الإدارة")
        err?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp)) }
        Spacer(Modifier.height(12.dp))
        Button(
            enabled = !busy && key.trim().length >= 16,
            onClick = {
                busy = true; err = null
                scope.launch {
                    try { Api.call(key.trim(), "clients_list"); onSaved(key.trim()) }
                    catch (e: ApiError) { err = e.message }
                    busy = false
                }
            },
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (busy) "جارٍ التحقق…" else "دخول") }
    }
}

@Composable
fun SettingsScreen(activity: FragmentActivity, onBack: () -> Unit, onForget: () -> Unit) {
    var lock by remember { mutableStateOf(Vault.lockOn(activity)) }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, null) }
            Text("الإعدادات", fontSize = 18.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(12.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("قفل التطبيق بالبصمة", fontWeight = FontWeight.Bold)
                Text("يطلب البصمة عند كل فتح للتطبيق", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Switch(checked = lock, onCheckedChange = { lock = it; Vault.setLock(activity, it) })
        }
        Spacer(Modifier.height(24.dp))
        OutlinedButton(onClick = onForget, modifier = Modifier.fillMaxWidth()) { Text("نسيان مفتاح الإدارة على هذا الجهاز") }
    }
}

private fun statusOf(c: JSONObject): Pair<String, Boolean> {
    if (c.has("isActive") && !c.optBoolean("isActive", true)) return "معطّل" to false
    if (c.optBoolean("isPermanent", false)) return "دائم" to true
    val exp = Dates.parseIso(c.optString("trialExpiresAt", ""))
    if (exp <= 0) return "بلا مدة" to true
    val left = exp - System.currentTimeMillis()
    if (left < 0) return "منتهي" to false
    val days = (left / 86400000L).toInt()
    return (if (days == 0) "ينتهي اليوم" else "متبقي $days يوم") to true
}

@Composable
fun ClientsScreen(key: String, tick: Int, onOpen: (JSONObject) -> Unit, onCreate: () -> Unit, onSettings: () -> Unit, onTools: () -> Unit, onBadKey: () -> Unit) {
    var list by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var err by remember { mutableStateOf<String?>(null) }
    var q by remember { mutableStateOf("") }
    var local by remember { mutableStateOf(0) }
    LaunchedEffect(tick, local) {
        loading = true; err = null
        try {
            val a: JSONArray = Api.call(key, "clients_list").optJSONArray("clients") ?: JSONArray()
            list = (0 until a.length()).mapNotNull { a.optJSONObject(it) }.filter { it.optString("role") != "admin" }
        } catch (e: ApiError) {
            if (e.code == 401) onBadKey() else err = e.message
        }
        loading = false
    }
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
            Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("الحسابات (${list.size})", fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                IconButton(onClick = { local++ }) { Icon(Icons.Filled.Refresh, "تحديث") }
                IconButton(onClick = onTools) { Icon(Icons.Filled.Build, "أدوات الإدارة") }
                IconButton(onClick = onSettings) { Icon(Icons.Filled.Settings, "الإعدادات") }
            }
            OutlinedTextField(q, { q = it }, placeholder = { Text("بحث بالاسم أو المتجر") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            AlertsBanner(key, tick + local, onClick = onTools)
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            if (loading && list.isEmpty()) Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            val shown = list.filter {
                q.isBlank() || it.optString("storeName").contains(q, true) || it.optString("displayName").contains(q, true) || it.optString("username").contains(q, true)
            }
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(shown, key = { it.optString("uid") }) { c ->
                    val (label, good) = statusOf(c)
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable { onOpen(c) },
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        shape = RoundedCornerShape(14.dp),
                    ) {
                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(c.optString("storeName").ifEmpty { c.optString("displayName") }, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                Text("@" + c.optString("username"), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Text(label, color = if (good) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                    }
                }
                item { Spacer(Modifier.height(88.dp)) }
            }
        }
        FloatingActionButton(onClick = onCreate, modifier = Modifier.align(Alignment.BottomStart).padding(20.dp)) { Icon(Icons.Filled.Add, "حساب جديد") }
    }
}

@Composable
fun CreateDialog(key: String, onClose: () -> Unit, onCreated: () -> Unit) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var store by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var delta by remember { mutableStateOf(true) }
    var cUrl by remember { mutableStateOf("") }
    var cKey by remember { mutableStateOf("") }
    var token by remember { mutableStateOf("") }
    var cOn by remember { mutableStateOf(true) }
    val flags = remember { androidx.compose.runtime.mutableStateMapOf<String, Boolean>().also { m -> FEATURES.forEach { m[it.key] = it.defaultOn } } }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    // بعد نجاح إنشاء الحساب نتذكّر معرّفه: إن فشلت خطوة لاحقة فإعادة الضغط تكمل الإعداد ولا تحاول الإنشاء ثانيةً («الاسم مستخدم»)
    var createdUid by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text("حساب جديد") },
        text = {
            Column(Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedTextField(username, { username = it }, label = { Text("اسم المستخدم (إنكليزي)") }, singleLine = true)
                OutlinedTextField(password, { password = it }, label = { Text("كلمة المرور (6 فأكثر)") }, singleLine = true)
                OutlinedTextField(store, { store = it }, label = { Text("اسم المتجر") }, singleLine = true)
                OutlinedTextField(name, { name = it }, label = { Text("اسم صاحب الحساب") }, singleLine = true)
                OutlinedTextField(phone, { phone = it }, label = { Text("الهاتف") }, singleLine = true)
                Text("السحابة الخاصة بالمحل (اختياري)", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                OutlinedTextField(cUrl, { cUrl = it }, label = { Text("رابط السحابة") }, singleLine = true)
                OutlinedTextField(cKey, { cKey = it }, label = { Text("مفتاح السحابة (anon)") }, singleLine = true)
                SecretField(token, { token = it }, "رمز السحابة (Access Token)")
                Row(verticalAlignment = Alignment.CenterVertically) { Text("السحابة مفعّلة", Modifier.weight(1f)); Switch(cOn, { cOn = it }) }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(delta, { delta = it })
                    Text("تفعيل نظام التغييرات (مُوصى به)", fontSize = 13.sp)
                }
                Text("الصلاحيات والميزات", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                FEATURES.forEach { f ->
                    Row(verticalAlignment = Alignment.CenterVertically) { Text(f.label, Modifier.weight(1f), fontSize = 13.sp); Switch(flags[f.key] == true, { flags[f.key] = it }) }
                }
                err?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            Button(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch {
                    var created = createdUid != null
                    try {
                        val hasCloud = cUrl.isNotBlank()
                        if (createdUid == null) {
                            Api.call(key, "client_create") {
                                put("username", username.trim()); put("password", password)
                                put("storeName", store.trim()); put("displayName", name.trim()); put("phone", phone.trim()); put("delta", delta)
                            }
                            created = true
                            createdUid = "user_" + username.trim().lowercase()
                        }
                        val uid = createdUid!!
                        val fields = org.json.JSONObject()
                        FEATURES.forEach { fields.put(it.key, flags[it.key] == true) }
                        if (hasCloud) fields.put("cloud", org.json.JSONObject().put("url", cUrl.trim().trimEnd('/')).put("anonKey", cKey.trim()).put("enabled", cOn).put("delta", false))
                        Api.call(key, "client_update") { put("uid", uid); put("fields", fields) }
                        if (hasCloud && token.isNotBlank()) Api.call(key, "save_token") { put("uid", uid); put("accessToken", token.trim()) }
                        var note: String? = null
                        if (hasCloud && delta && cOn) {
                            if (token.isBlank()) note = "أُنشئ الحساب بدون نظام التغييرات: أدخل الرمز من شاشة الحساب ثم أعد الحفظ ليُفعَّل."
                            else {
                                try { Api.call(key, "apply") { put("uid", uid) } } catch (e: ApiError) { }
                                val t = Api.call(key, "shop_test") { put("uid", uid) }
                                if (t.optBoolean("ok") && t.optBoolean("deltaReady")) {
                                    fields.put("cloud", org.json.JSONObject().put("url", cUrl.trim().trimEnd('/')).put("anonKey", cKey.trim()).put("enabled", cOn).put("delta", true))
                                    Api.call(key, "client_update") { put("uid", uid); put("fields", fields) }
                                } else note = "أُنشئ الحساب لكن قاعدة المحل ليست جاهزة لنظام التغييرات بعد (لم يُفعَّل)."
                            }
                        }
                        if (note != null) err = note else onCreated()
                        if (note != null) { /* يبقى الحوار ليرى المدير الملاحظة */ }
                    } catch (e: ApiError) {
                        err = if (created) "أُنشئ الحساب لكن تعذّر إكمال الإعداد: ${e.message}\nأصلح السبب واضغط «إنشاء» مرة ثانية لإكمال الإعداد (لن يُنشأ الحساب مرتين)." else e.message
                    }
                    busy = false
                }
            }) { Text(if (busy) "…" else "إنشاء") }
        },
        dismissButton = { TextButton(onClick = { if (!busy) { if (err?.startsWith("أُنشئ") == true) onCreated() else onClose() } }) { Text(if (err?.startsWith("أُنشئ") == true) "إغلاق" else "إلغاء") } },
    )
}


/** حقل سرّي بعلامة عين لإظهار/إخفاء القيمة. */
@Composable
fun SecretField(value: String, onChange: (String) -> Unit, label: String) {
    var show by remember { mutableStateOf(false) }
    OutlinedTextField(
        value, onChange,
        label = { Text(label) }, singleLine = true,
        visualTransformation = if (show) androidx.compose.ui.text.input.VisualTransformation.None else PasswordVisualTransformation(),
        trailingIcon = {
            IconButton(onClick = { show = !show }) {
                Icon(if (show) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, if (show) "إخفاء" else "إظهار")
            }
        },
        modifier = Modifier.fillMaxWidth(),
    )
}
