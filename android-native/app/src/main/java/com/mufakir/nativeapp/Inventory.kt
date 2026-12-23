package com.mufakir.nativeapp

import android.Manifest
import java.io.File
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material.icons.filled.Add
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardType
import kotlinx.coroutines.launch
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import org.json.JSONObject
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

private fun num(v: Double): String = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

@Composable
private fun Thumb(p: Prod, size: Int, version: Int) {
    val ctx = LocalContext.current
    val cs = MaterialTheme.colorScheme
    val bmp by androidx.compose.runtime.produceState<android.graphics.Bitmap?>(LocalImages.peek(p.id), p.id, version) {
        value = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { LocalImages.thumb(ctx, p.id) }
    }
    Box(Modifier.size(size.dp).clip(RoundedCornerShape(14.dp)).background(cs.secondaryContainer), contentAlignment = Alignment.Center) {
        val b0 = bmp
        if (b0 != null) Image(b0.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Icon(Icons.Filled.Inventory2, null, tint = cs.onSecondaryContainer, modifier = Modifier.size((size / 2).dp))
    }
}

@Composable
fun InventoryScreen(session: Session, all0: List<Prod>, loading: Boolean, onSaved: () -> Unit, promotions: org.json.JSONArray? = null, serialsOn: Boolean = false, settings: org.json.JSONObject? = null) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    val hiddenNow = remember { androidx.compose.runtime.mutableStateListOf<String>() }
    val all = if (hiddenNow.isEmpty()) all0 else all0.filter { it.id !in hiddenNow }
    var q by remember { mutableStateOf("") }
    var onlyLow by remember { mutableStateOf(false) }
    var sel by remember { mutableStateOf<Prod?>(null) }
    var editing by remember { mutableStateOf<Prod?>(null) }
    var adding by remember { mutableStateOf(false) }
    var imgVersion by remember { mutableIntStateOf(0) }
    var msg by remember { mutableStateOf<String?>(null) }

    // صور رُفعت من جهاز آخر (الويندوز أو هاتف آخر): تُنزَّل تلقائياً وتظهر هنا
    androidx.compose.runtime.LaunchedEffect(all, settings) {
        ImgSync.on = settings?.optBoolean("imgCloudSync", true) != false
        if (!ImgSync.on) return@LaunchedEffect
        val map = settings?.optJSONObject("cloudImgMap") ?: JSONObject()
        val base = settings?.optString("cloudImgBase").orEmpty()
        val got = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            var n = 0
            if (base.isNotEmpty()) for (p in all) if (map.has(p.id) && !LocalImages.has(ctx, p.id) && LocalImages.pull(ctx, p.id, base, map.optLong(p.id))) n++
            n
        }
        if (got > 0) imgVersion++
        // رفع تلقائي للصور المحلية التي لم تُرفع بعد (دفعة صغيرة في كل مرة)
        val pending = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { all.filter { LocalImages.has(ctx, it.id) && !map.has(it.id) }.take(15) }
        for (p in pending) { if (R2Upload.upload(ctx, session, p.id) != null) break }
    }

    val shown = remember(all, q, onlyLow) {
        val t = q.trim().lowercase()
        all.filter { p ->
            (!onlyLow || p.stock <= 0.0) &&
                (t.isEmpty() || p.name.lowercase().contains(t) || p.code.lowercase().contains(t) || p.extra.any { it.lowercase().contains(t) })
        }.sortedWith(compareByDescending<Prod> { it.code.isNotEmpty() || it.extra.isNotEmpty() }.thenBy { it.name })
    }

    fun scan() {
        try {
            val sc = GmsBarcodeScanning.getClient(ctx)
            sc.startScan()
                .addOnSuccessListener { b: Barcode -> q = b.rawValue ?: "" }
                .addOnFailureListener { msg = "تعذر تشغيل الماسح. تأكد من خدمات جوجل بلاي." }
        } catch (e: Exception) { msg = "تعذر تشغيل الماسح." }
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(16.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("المواد والمخزن", Modifier.weight(1f), fontSize = 22.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            if (LocalPerms.current.can("canAddNewProduct")) FilledTonalButton(onClick = { adding = true }, shape = RoundedCornerShape(16.dp)) {
                Icon(Icons.Filled.Add, null); Spacer(Modifier.size(4.dp)); Text("مادة")
            }
        }
        Spacer(Modifier.height(10.dp))
        OutlinedTextField(
            value = q, onValueChange = { q = it }, singleLine = true,
            placeholder = { Text("ابحث بالاسم أو الباركود") },
            leadingIcon = { Icon(Icons.Filled.Search, null) },
            trailingIcon = {
                Row {
                    if (q.isNotEmpty()) IconButton(onClick = { q = "" }) { Icon(Icons.Filled.Close, "مسح") }
                    IconButton(onClick = { scan() }) { Icon(Icons.Filled.QrCodeScanner, "مسح باركود") }
                }
            },
            shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth(),
        )
        Row(Modifier.padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            FilterChip(selected = !onlyLow, onClick = { onlyLow = false }, label = { Text("الكل (${all.size})") })
            FilterChip(selected = onlyLow, onClick = { onlyLow = true }, label = { Text("النافدة (${all.count { it.stock <= 0.0 }})") })
        }
        if (msg != null) Text(msg!!, color = cs.error, fontSize = 12.sp)
        if (shown.isEmpty()) {
            Text(if (loading) "جارٍ التحميل…" else "لا توجد مواد مطابقة", fontSize = 13.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(vertical = 24.dp))
        }
        LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(shown, key = { it.id.ifEmpty { it.name + it.code } }) { p ->
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.surface)
                        .clickable { sel = p }.padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Thumb(p, 54, imgVersion)
                    Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                        Text(p.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface, maxLines = 2)
                        val codes = (listOf(p.code) + p.extra).filter { it.isNotEmpty() }
                        codes.forEach { Text(it, fontSize = 11.sp, color = cs.onSurfaceVariant) }
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        DiscPrice(p.price, Promo.simpleDiscounted(p.id, p.price, promotions))
                        Text(
                            if (p.stock <= 0.0) "نافدة" else "المخزون ${num(p.stock)}", fontSize = 11.sp,
                            color = if (p.stock <= 0.0) cs.error else cs.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }

    sel?.let { p -> ProductDialog(session, p, imgVersion, onChanged = { imgVersion++ }, onEdit = { editing = p; sel = null }, onClose = { sel = null }, onDeleted = { sel?.let { hiddenNow.add(it.id) }; sel = null; onSaved() }) }
    if (adding || editing != null) {
        EditDialog(session, editing, serialsOn, onDone = { adding = false; editing = null; onSaved() }, onClose = { adding = false; editing = null })
    }
}

@Composable
private fun ProductDialog(session: Session, p: Prod, version: Int, onChanged: () -> Unit, onEdit: () -> Unit, onClose: () -> Unit, onDeleted: () -> Unit) {
    val ctx = LocalContext.current
    val cs = MaterialTheme.colorScheme
    var note by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val role = LocalRole.current
    var confirmDel by remember { mutableStateOf(false) }
    fun pushCloud() { scope.launch { R2Upload.upload(ctx, session, p.id)?.let { note = it } } }

    val camFile = remember { File(File(ctx.cacheDir, "cam").apply { mkdirs() }, "p.jpg") }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok: Boolean ->
        if (ok) { if (LocalImages.saveFromFile(ctx, p.id, camFile)) { onChanged(); note = "تم حفظ الصورة."; pushCloud() } else note = "تعذر قراءة الصورة." }
    }
    fun openCamera() {
        try { camera.launch(androidx.core.content.FileProvider.getUriForFile(ctx, ctx.packageName + ".files", camFile)) }
        catch (e: Throwable) { note = "تعذر فتح الكاميرا على هذا الجهاز." }
    }
    val perm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) openCamera() else note = "لا يمكن استخدام الكاميرا بدون إذن."
    }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { u: Uri? ->
        if (u != null) {
            if (LocalImages.saveFromUri(ctx, p.id, u)) { onChanged(); note = "تم حفظ الصورة."; pushCloud() } else note = "تعذر قراءة الصورة."
        }
    }
    fun openGallery() { try { gallery.launch("image/*") } catch (e: Throwable) { note = "تعذر فتح المعرض على هذا الجهاز." } }
    val mediaPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) openGallery() else note = "لا يمكن فتح المعرض بدون إذن الوصول إلى الصور."
    }
    val mediaName = if (android.os.Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE

    var showMv by remember { mutableStateOf(false) }
    if (showMv) ProductMovementDialog(p, AppFlags.invoices, onClose = { showMv = false })
    if (confirmDel) AlertDialog(
        onDismissRequest = { confirmDel = false },
        title = { Text("حذف «" + p.name + "»؟") },
        text = { Text("تُنقل المادة إلى سلة المحذوفات ويمكن استرجاعها خلال 3 أيام من برنامج الويندوز.", fontSize = 13.sp) },
        confirmButton = { TextButton(onClick = { confirmDel = false; scope.launch {
            if (role != Roles.ADMIN) { android.widget.Toast.makeText(ctx, "حذف المادة متاح للأدمن فقط.", android.widget.Toast.LENGTH_LONG).show(); return@launch }
            // تختفي المادة فوراً ويُغلق الحوار؛ الحذف الفعلي من السحابة يتم بعده تلقائياً (ويُعاد عند توفر الإنترنت)
            PendingDeletes.add(ctx, session.uid, p.id, p.name)
            android.widget.Toast.makeText(ctx, "تم حذف «" + p.name + "»", android.widget.Toast.LENGTH_SHORT).show()
            onDeleted()
        } }) { Text("حذف", color = cs.error) } },
        dismissButton = { TextButton(onClick = { confirmDel = false }) { Text("إلغاء") } },
    )
    AlertDialog(
        onDismissRequest = onClose,
        confirmButton = { TextButton(onClick = onClose) { Text("إغلاق") } },
        dismissButton = { Row {
            if (role == Roles.ADMIN) TextButton(onClick = { confirmDel = true }) { Text("حذف المادة", color = cs.error) }
            TextButton(onClick = { showMv = true }) { Text("سجل الحركة") }
            if (LocalPerms.current.can("canEditProductPrice")) TextButton(onClick = onEdit) { Text("تعديل") }
        } },
        title = { Text(p.name, fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                Thumb(p, 160, version)
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = {
                        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) openCamera()
                        else perm.launch(Manifest.permission.CAMERA)
                    }) { Icon(Icons.Filled.CameraAlt, null); Spacer(Modifier.size(6.dp)); Text("التقاط") }
                    TextButton(onClick = {
                        if (ContextCompat.checkSelfPermission(ctx, mediaName) == PackageManager.PERMISSION_GRANTED) openGallery()
                        else mediaPerm.launch(mediaName)
                    }) { Icon(Icons.Filled.Image, null); Spacer(Modifier.size(6.dp)); Text("من المعرض") }
                }
                if (LocalImages.has(ctx, p.id)) TextButton(onClick = { LocalImages.delete(ctx, p.id); onChanged() }) { Text("حذف الصورة", color = cs.error) }
                Spacer(Modifier.height(6.dp))
                Text("سعر المفرد: " + num(p.price) + " د.ع", fontSize = 13.sp)
                if (p.wholesale > 0) Text("سعر الجملة: " + num(p.wholesale) + " د.ع", fontSize = 13.sp)
                if (p.superW > 0) Text("جملة الجملة: " + num(p.superW) + " د.ع", fontSize = 13.sp)
                if (p.special > 0) Text("السعر الخاص: " + num(p.special) + " د.ع", fontSize = 13.sp)
                if (LocalPerms.current.can("canViewCostPrice")) Text("سعر الشراء: " + num(p.cost) + " د.ع", fontSize = 13.sp, color = cs.onSurfaceVariant)
                if (LocalPerms.current.can("canViewCostPrice") && p.cost > 0 && p.price > 0) Text("الربح للقطعة: " + num(p.price - p.cost) + " د.ع", fontSize = 13.sp, color = cs.primary)
                Text("المخزون: " + num(p.stock) + (if (p.unit.isNotEmpty()) " " + p.unit else ""), fontSize = 13.sp)
                if (p.perCarton > 0) Text("القطع في الكرتون: " + num(p.perCarton), fontSize = 13.sp)
                if (p.perDozen > 0) Text("القطع في الدرزن: " + num(p.perDozen), fontSize = 13.sp)
                if (p.category.isNotEmpty()) Text("الفئة: " + p.category, fontSize = 13.sp)
                (listOf(p.code) + p.extra).filter { it.isNotEmpty() }.forEach { Text(it, fontSize = 12.sp, color = cs.onSurfaceVariant) }
                if (note != null) Text(note!!, fontSize = 12.sp, color = cs.primary)
            }
        },
    )
}

@Composable
internal fun EditDialog(session: Session, p: Prod?, serialsOn: Boolean, onDone: () -> Unit, onClose: () -> Unit, initialCode: String = "") {
    val ctx = LocalContext.current
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(p?.name ?: "") }
    var code by remember { mutableStateOf(p?.code ?: initialCode) }
    var cat by remember { mutableStateOf(p?.category ?: "") }
    var cost by remember { mutableStateOf(if (p != null && p.cost != 0.0) num(p.cost).replace(",", "") else "") }
    var price by remember { mutableStateOf(if (p != null) num(p.price).replace(",", "") else "") }
    var stock by remember { mutableStateOf(if (p != null) num(p.stock).replace(",", "") else "") }
    fun s0(v: Double) = if (v != 0.0) num(v).replace(",", "") else ""
    var wh by remember { mutableStateOf(s0(p?.wholesale ?: 0.0)) }
    var sw by remember { mutableStateOf(s0(p?.superW ?: 0.0)) }
    var sp by remember { mutableStateOf(s0(p?.special ?: 0.0)) }
    var pc by remember { mutableStateOf(s0(p?.perCarton ?: 0.0)) }
    var pd by remember { mutableStateOf(s0(p?.perDozen ?: 0.0)) }
    var unit by remember { mutableStateOf(p?.unit ?: "") }
    var extra by remember { mutableStateOf((p?.extra ?: emptyList()).joinToString("\n")) }
    var track by remember { mutableStateOf(p?.trackSerials ?: false) }
    var serialsTxt by remember { mutableStateOf((p?.serials ?: emptyList()).joinToString("\n")) }
    val expiryShown = AppFlags.expiryOn || (p?.expiry ?: "").isNotEmpty()
    var expiry by remember { mutableStateOf(p?.expiry ?: "") }
    val usdAvail = AppFlags.usdOn && AppFlags.usdRate > 0
    var usdOn by remember { mutableStateOf(p?.usdOn ?: false) }
    var uCost by remember { mutableStateOf(if (p != null && p.usdCost != 0.0) p.usdCost.toString().removeSuffix(".0") else "") }
    var uRetail by remember { mutableStateOf(if (p != null && p.usdRetail != 0.0) p.usdRetail.toString().removeSuffix(".0") else "") }
    var uWhole by remember { mutableStateOf(if (p != null && p.usdWholesale != 0.0) p.usdWholesale.toString().removeSuffix(".0") else "") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    var looking by remember { mutableStateOf(false) }
    var lookupMsg by remember { mutableStateOf<String?>(null) }
    var lastLooked by remember { mutableStateOf("") }
    val canCost = LocalPerms.current.can("canViewCostPrice")

    // مادة جديدة: عند كتابة/مسح الباركود نبحث في الكتالوج المشترك ثم البيانات العالمية (كما في تطبيق الويب)
    androidx.compose.runtime.LaunchedEffect(code) {
        if (p != null) return@LaunchedEffect
        val c = code.trim()
        if (c.length < 3 || c == lastLooked) return@LaunchedEffect
        kotlinx.coroutines.delay(700)
        looking = true; lookupMsg = null
        val hit = try { ProductLookup.find(c) } catch (e: Exception) { null }
        looking = false; lastLooked = c
        if (hit != null) {
            if (name.isBlank()) name = hit.name
            if (cat.isBlank() && !hit.category.isNullOrBlank() && hit.category != "عام") cat = hit.category
            if (unit.isBlank() && !hit.unit.isNullOrBlank()) unit = hit.unit
            if (pc.isBlank() && (hit.perCarton ?: 0.0) > 1) pc = num(hit.perCarton!!).replace(",", "")
            if (price.isBlank() && hit.retail != null) price = num(hit.retail).replace(",", "")
            if (canCost && cost.isBlank() && hit.cost != null) cost = num(hit.cost).replace(",", "")
            lookupMsg = (if (hit.source == "catalog") "✅ وُجدت في الكتالوج المشترك" else "✅ وُجدت في البيانات العالمية") +
                if (!hit.translated) " — تعذّرت ترجمة الاسم فبقي بلغته الأصلية، عدّله يدوياً" else ""
        } else lookupMsg = "لم يُعثر على اسم المادة تلقائياً. اكتبها يدوياً."
    }

    fun n(s: String) = s.trim().replace(",", "").toDoubleOrNull() ?: 0.0
    val numKb = KeyboardOptions(keyboardType = KeyboardType.Decimal)

    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text(if (p == null) "مادة جديدة" else "تعديل المادة", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("الاسم") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(
                    code, { code = it }, label = { Text("الباركود") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    trailingIcon = {
                        IconButton(onClick = {
                            try {
                                GmsBarcodeScanning.getClient(ctx).startScan().addOnSuccessListener { b: Barcode -> code = b.rawValue ?: code }
                            } catch (e: Exception) { err = "تعذر تشغيل الماسح." }
                        }) { Icon(Icons.Filled.QrCodeScanner, "مسح") }
                    },
                )
                if (looking) Text("جارٍ البحث في الكتالوج والبيانات العالمية…", fontSize = 12.sp, color = cs.primary)
                else if (lookupMsg != null) Text(lookupMsg!!, fontSize = 12.sp, color = cs.primary)
                OutlinedTextField(cat, { cat = it }, label = { Text("الفئة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(extra, { extra = it }, label = { Text("باركودات إضافية (واحد بكل سطر)") }, minLines = 1, maxLines = 4, modifier = Modifier.fillMaxWidth(),
                    trailingIcon = { IconButton(onClick = {
                        try { GmsBarcodeScanning.getClient(ctx).startScan().addOnSuccessListener { b: Barcode -> b.rawValue?.let { v -> if (!extra.split("\n").map { x -> x.trim() }.contains(v)) extra = if (extra.isBlank()) v else extra.trimEnd() + "\n" + v } } }
                        catch (e: Exception) { err = "تعذر تشغيل الماسح." }
                    }) { Icon(Icons.Filled.QrCodeScanner, "مسح") } })
                if (usdAvail || usdOn) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.Checkbox(checked = usdOn, onCheckedChange = { usdOn = it })
                        Text("التسعير بالدولار (سعر الصرف " + num(AppFlags.usdRate) + ")", fontSize = 13.sp)
                    }
                    if (usdOn) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (canCost) OutlinedTextField(uCost, { uCost = it }, label = { Text("الشراء $") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                            OutlinedTextField(uRetail, { uRetail = it }, label = { Text("المفرد $") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                            OutlinedTextField(uWhole, { uWhole = it }, label = { Text("الجملة $") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                        }
                        Text("بالدينار: شراء " + num(n(uCost) * AppFlags.usdRate) + " · مفرد " + num(n(uRetail) * AppFlags.usdRate) + " · جملة " + num((if (n(uWhole) > 0) n(uWhole) else n(uRetail)) * AppFlags.usdRate), fontSize = 11.sp, color = cs.primary)
                    }
                }
                if (!usdOn) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (LocalPerms.current.can("canViewCostPrice")) OutlinedTextField(cost, { cost = it }, label = { Text("الشراء") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                    OutlinedTextField(price, { price = it }, label = { Text("المفرد") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!usdOn) OutlinedTextField(wh, { wh = it }, label = { Text("الجملة") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                    OutlinedTextField(sw, { sw = it }, label = { Text("جملة الجملة") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(sp, { sp = it }, label = { Text("السعر الخاص") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(pc, { pc = it }, label = { Text("قطع/كرتون") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                    OutlinedTextField(pd, { pd = it }, label = { Text("قطع/درزن") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(unit, { unit = it }, label = { Text("الوحدة (قطعة)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(stock, { stock = it }, label = { Text("المخزون") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.fillMaxWidth())
                if (expiryShown) OutlinedTextField(expiry, { expiry = it }, label = { Text("تاريخ انتهاء الصلاحية (YYYY-MM-DD)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                if (serialsOn || track) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.Checkbox(checked = track, onCheckedChange = { track = it })
                        Text("تتبّع بالأرقام التسلسلية (IMEI / Serial)", fontSize = 13.sp)
                    }
                    if (track) {
                        OutlinedTextField(serialsTxt, { serialsTxt = it }, label = { Text("الأرقام المتاحة (رقم في كل سطر)") }, minLines = 3, maxLines = 8, modifier = Modifier.fillMaxWidth(),
                            trailingIcon = { IconButton(onClick = {
                                try { GmsBarcodeScanning.getClient(ctx).startScan().addOnSuccessListener { b: Barcode -> b.rawValue?.let { v -> if (!serialsTxt.split("\n").map { x -> x.trim() }.contains(v)) serialsTxt = if (serialsTxt.isBlank()) v else serialsTxt.trimEnd() + "\n" + v } } }
                                catch (e: Exception) { err = "تعذر تشغيل الماسح." }
                            }) { Icon(Icons.Filled.QrCodeScanner, "مسح") } })
                        Text("المتاح للبيع: " + serialsTxt.split("\n", ",", ";", "،").map { it.trim() }.filter { it.isNotEmpty() }.distinct().size, fontSize = 11.sp, color = cs.onSurfaceVariant)
                    }
                }
                if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch {
                    try {
                        if (expiry.isNotBlank() && !Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(expiry.trim())) throw CloudException("اكتب تاريخ الصلاحية بصيغة 2026-12-31.")
                        val rate = AppFlags.usdRate
                        val ic = if (usdOn) Math.round(n(uCost) * rate).toDouble() else n(cost)
                        val ir = if (usdOn) Math.round(n(uRetail) * rate).toDouble() else n(price)
                        val iw = if (usdOn) Math.round((if (n(uWhole) > 0) n(uWhole) else n(uRetail)) * rate).toDouble() else n(wh)
                        StoreRepo.saveProduct(
                            session, p?.id,
                            ProdFields(
                                name, code, extra.split("\n", ",").map { it.trim() }.filter { it.isNotEmpty() && it != code.trim() }.distinct(),
                                cat, unit, ic, ir, iw, n(sw), n(sp), n(pc), n(pd), n(stock),
                                track, if (track || serialsTxt.isNotBlank()) serialsTxt.split("\n", ",", ";", "،").map { it.trim() }.filter { it.isNotEmpty() }.distinct() else null,
                                expiry = if (expiryShown && expiry.trim() != (p?.expiry ?: "")) expiry.trim() else null,
                                usd = if (usdOn) listOf(n(uCost), n(uRetail), if (n(uWhole) > 0) n(uWhole) else n(uRetail)) else null,
                                usdOff = !usdOn && (p?.usdOn == true),
                            ),
                        )
                        onDone()
                    } catch (e: Exception) { err = e.msg }
                    busy = false
                }
            }) { Text(if (busy) "جارٍ الحفظ…" else "حفظ") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إلغاء") } },
    )
}
