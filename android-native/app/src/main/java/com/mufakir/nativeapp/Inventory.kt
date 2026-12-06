package com.mufakir.nativeapp

import android.Manifest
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
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

private fun num(v: Double): String = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

@Composable
private fun Thumb(p: Prod, size: Int, version: Int) {
    val ctx = LocalContext.current
    val cs = MaterialTheme.colorScheme
    val bmp = remember(p.id, version) { LocalImages.get(ctx, p.id) }
    Box(Modifier.size(size.dp).clip(RoundedCornerShape(14.dp)).background(cs.secondaryContainer), contentAlignment = Alignment.Center) {
        if (bmp != null) Image(bmp.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Icon(Icons.Filled.Inventory2, null, tint = cs.onSecondaryContainer, modifier = Modifier.size((size / 2).dp))
    }
}

@Composable
fun InventoryScreen(session: Session, all: List<Prod>, loading: Boolean, onSaved: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val ctx = LocalContext.current
    var q by remember { mutableStateOf("") }
    var onlyLow by remember { mutableStateOf(false) }
    var sel by remember { mutableStateOf<Prod?>(null) }
    var editing by remember { mutableStateOf<Prod?>(null) }
    var adding by remember { mutableStateOf(false) }
    var imgVersion by remember { mutableIntStateOf(0) }
    var msg by remember { mutableStateOf<String?>(null) }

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
            FilledTonalButton(onClick = { adding = true }, shape = RoundedCornerShape(16.dp)) {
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
                        Text(num(p.price), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
                        Text(
                            if (p.stock <= 0.0) "نافدة" else "المخزون ${num(p.stock)}", fontSize = 11.sp,
                            color = if (p.stock <= 0.0) cs.error else cs.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }

    sel?.let { p -> ProductDialog(p, imgVersion, onChanged = { imgVersion++ }, onEdit = { editing = p; sel = null }, onClose = { sel = null }) }
    if (adding || editing != null) {
        EditDialog(session, editing, onDone = { adding = false; editing = null; onSaved() }, onClose = { adding = false; editing = null })
    }
}

@Composable
private fun ProductDialog(p: Prod, version: Int, onChanged: () -> Unit, onEdit: () -> Unit, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val cs = MaterialTheme.colorScheme
    var note by remember { mutableStateOf<String?>(null) }

    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()) { b: Bitmap? ->
        if (b != null) { LocalImages.save(ctx, p.id, b); onChanged(); note = "تم حفظ الصورة على هذا الجهاز." }
    }
    val perm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) camera.launch(null) else note = "لا يمكن استخدام الكاميرا بدون إذن."
    }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { u: Uri? ->
        if (u != null) {
            if (LocalImages.saveFromUri(ctx, p.id, u)) { onChanged(); note = "تم حفظ الصورة على هذا الجهاز." } else note = "تعذر قراءة الصورة."
        }
    }

    AlertDialog(
        onDismissRequest = onClose,
        confirmButton = { TextButton(onClick = onClose) { Text("إغلاق") } },
        dismissButton = { TextButton(onClick = onEdit) { Text("تعديل") } },
        title = { Text(p.name, fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                Thumb(p, 160, version)
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = {
                        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) camera.launch(null)
                        else perm.launch(Manifest.permission.CAMERA)
                    }) { Icon(Icons.Filled.CameraAlt, null); Spacer(Modifier.size(6.dp)); Text("التقاط") }
                    TextButton(onClick = { gallery.launch("image/*") }) { Icon(Icons.Filled.Image, null); Spacer(Modifier.size(6.dp)); Text("من المعرض") }
                }
                if (LocalImages.has(ctx, p.id)) TextButton(onClick = { LocalImages.delete(ctx, p.id); onChanged() }) { Text("حذف الصورة", color = cs.error) }
                Spacer(Modifier.height(6.dp))
                Text("السعر: " + num(p.price) + " د.ع", fontSize = 13.sp)
                Text("المخزون: " + num(p.stock), fontSize = 13.sp)
                if (p.category.isNotEmpty()) Text("الفئة: " + p.category, fontSize = 13.sp)
                (listOf(p.code) + p.extra).filter { it.isNotEmpty() }.forEach { Text(it, fontSize = 12.sp, color = cs.onSurfaceVariant) }
                if (note != null) Text(note!!, fontSize = 12.sp, color = cs.primary)
            }
        },
    )
}

@Composable
private fun EditDialog(session: Session, p: Prod?, onDone: () -> Unit, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(p?.name ?: "") }
    var code by remember { mutableStateOf(p?.code ?: "") }
    var cat by remember { mutableStateOf(p?.category ?: "") }
    var cost by remember { mutableStateOf(if (p != null && p.cost != 0.0) num(p.cost).replace(",", "") else "") }
    var price by remember { mutableStateOf(if (p != null) num(p.price).replace(",", "") else "") }
    var stock by remember { mutableStateOf(if (p != null) num(p.stock).replace(",", "") else "") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }

    fun n(s: String) = s.trim().replace(",", "").toDoubleOrNull() ?: 0.0
    val numKb = KeyboardOptions(keyboardType = KeyboardType.Decimal)

    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text(if (p == null) "مادة جديدة" else "تعديل المادة", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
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
                OutlinedTextField(cat, { cat = it }, label = { Text("الفئة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(cost, { cost = it }, label = { Text("الشراء") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                    OutlinedTextField(price, { price = it }, label = { Text("البيع") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(stock, { stock = it }, label = { Text("المخزون") }, singleLine = true, keyboardOptions = numKb, modifier = Modifier.fillMaxWidth())
                if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch {
                    try {
                        StoreRepo.saveProduct(session, p?.id, name, code, cat, n(cost), n(price), n(stock))
                        onDone()
                    } catch (e: Exception) { err = e.message ?: "تعذر الحفظ." }
                    busy = false
                }
            }) { Text(if (busy) "جارٍ الحفظ…" else "حفظ") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إلغاء") } },
    )
}
