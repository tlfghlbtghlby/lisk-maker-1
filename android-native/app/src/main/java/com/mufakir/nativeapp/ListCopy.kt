package com.mufakir.nativeapp

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** نسخ القوائم: تُحفظ على الجهاز فقط (نفس صيغة الويب) وتُلصق بأسعار هذا المحل. */
data class CopyLine(val code: String, val name: String, val qty: Double)
data class CopiedList(val id: String, val at: String, val name: String, val note: String, val from: String, val lines: List<CopyLine>)

object ListCopy {
    private const val P = "mufakir_copied_lists"
    private const val MAX = 50

    fun load(ctx: Context): List<CopiedList> = try {
        val a = JSONArray(ctx.getSharedPreferences(P, 0).getString("v1", "[]") ?: "[]")
        (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { o ->
            val ls = o.optJSONArray("lines") ?: JSONArray()
            CopiedList(o.optString("id"), o.optString("at"), o.optString("name"), o.optString("note"), o.optString("from"),
                (0 until ls.length()).mapNotNull { ls.optJSONObject(it) }.map { CopyLine(it.optString("code"), it.optString("name"), it.optDouble("qty", 0.0)) })
        }
    } catch (e: Exception) { emptyList() }

    private fun save(ctx: Context, l: List<CopiedList>) {
        val a = JSONArray()
        l.take(MAX).forEach { c ->
            a.put(JSONObject().put("id", c.id).put("at", c.at).put("name", c.name).put("note", c.note).put("from", c.from)
                .put("lines", JSONArray(c.lines.map { JSONObject().put("code", it.code).put("name", it.name).put("qty", it.qty) })))
        }
        ctx.getSharedPreferences(P, 0).edit().putString("v1", a.toString()).apply()
    }

    fun add(ctx: Context, name: String, note: String, from: String, lines: List<CopyLine>) {
        val at = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date())
        save(ctx, listOf(CopiedList("cl_" + System.currentTimeMillis(), at, name.trim().take(80), note.trim().take(200), from, lines)) + load(ctx))
    }
    fun remove(ctx: Context, id: String) = save(ctx, load(ctx).filter { it.id != id })

    private fun norm(s: String) = s.trim().lowercase().replace(Regex("[\\u064B-\\u0652ـ]"), "").replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ى', 'ي').replace('ة', 'ه')

    /** مطابقة المادة: بالباركود (غير الداخلي ذي 16 رقماً) ثم بالاسم. */
    fun match(prods: List<Prod>, code: String, name: String): Prod? {
        val k = code.trim()
        if (k.isNotEmpty() && k.length != 16) prods.firstOrNull { it.code == k || it.extra.contains(k) }?.let { return it }
        val n = norm(name)
        return if (n.isEmpty()) null else prods.firstOrNull { norm(it.name) == n }
    }
}

@Composable
fun CopyListDialog(lines: List<CopyLine>, from: String, onDone: (String) -> Unit, onClose: () -> Unit) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var name by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("نسخ القائمة (${lines.size} مادة)", fontSize = 15.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column {
                OutlinedTextField(name, { name = it }, singleLine = true, label = { Text("اسم القائمة") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(note, { note = it }, singleLine = true, label = { Text("ملاحظة (اختياري)") }, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
            }
        },
        confirmButton = { TextButton(enabled = lines.isNotEmpty(), onClick = { ListCopy.add(ctx, name, note, from, lines); onDone("تم نسخ القائمة.") }) { Text("نسخ") } },
        dismissButton = { TextButton(onClick = onClose) { Text("إلغاء") } },
    )
}

/** يختار قائمة منسوخة ويلصقها: يرجع المواد المطابقة وأسماء غير المطابقة والملاحظة. */
@Composable
fun PasteListDialog(prods: List<Prod>, onPaste: (List<Pair<Prod, Double>>, List<String>) -> Unit, onClose: () -> Unit) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val cs = MaterialTheme.colorScheme
    var tick by remember { mutableStateOf(0) }
    val list = remember(tick) { ListCopy.load(ctx) }
    fun paste(c: CopiedList, remove: Boolean) {
        val ok = ArrayList<Pair<Prod, Double>>(); val missing = ArrayList<String>()
        for (l in c.lines) { val p = ListCopy.match(prods, l.code, l.name); if (p != null && l.qty > 0) ok.add(p to l.qty) else missing.add(l.name.ifEmpty { l.code }) }
        if (remove) ListCopy.remove(ctx, c.id)
        onPaste(ok, missing)
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("لصق قائمة منسوخة", fontSize = 15.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.height(340.dp).verticalScroll(rememberScrollState())) {
                if (list.isEmpty()) Text("لا توجد قوائم منسوخة.", fontSize = 12.sp, color = cs.onSurfaceVariant)
                list.forEach { c ->
                    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                        Text(c.name.ifEmpty { "قائمة منسوخة" } + " · " + c.at, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        if (c.note.isNotEmpty()) Text("📝 " + c.note, fontSize = 11.sp, color = cs.primary)
                        Text(c.lines.take(3).joinToString(" ، ") { it.name + " × " + (if (it.qty % 1.0 == 0.0) it.qty.toLong().toString() else it.qty.toString()) } + (if (c.lines.size > 3) " …+" + (c.lines.size - 3) else ""), fontSize = 11.sp, color = cs.onSurfaceVariant)
                        Text("من: " + c.from, fontSize = 10.sp, color = cs.onSurfaceVariant)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(onClick = { paste(c, false) }) { Text("لصق") }
                            TextButton(onClick = { paste(c, true) }) { Text("لصق وإزالة") }
                            TextButton(onClick = { ListCopy.remove(ctx, c.id); tick++ }) { Text("حذف", color = cs.error) }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("إغلاق") } },
    )
}
