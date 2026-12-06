package com.mufakir.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private val KIND = mapOf("discount" to "خصم على مادة", "qty_discount" to "خصم عند أخذ عدد معين", "bonus_same" to "اشترِ N وخذ M من نفس المادة",
    "bonus_other" to "اشترِ N وخذ M من مادة أخرى", "nth_free" to "N والتالي مجاني")

/** حالة العرض (نفس getPromoStatus في الويب بدقة اليوم). */
fun promoStatus(p: JSONObject): String {
    if (!p.optBoolean("active", true)) return "paused"
    val today = todayStr()
    val s = p.optString("startDate").take(10); val e = p.optString("endDate").take(10)
    if (s.isNotEmpty() && today < s) return "scheduled"
    if (e.isNotEmpty() && today > e) return "expired"
    return "running"
}

@Composable
fun OffersScreen(session: Session, sm: StoreSummary?, onBack: () -> Unit, onChanged: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val arr = sm?.settingsRaw?.optJSONArray("promotions") ?: JSONArray()
    val list = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
    var err by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "رجوع") }
            Text("العروض والخصومات", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        }
        Text("يمكنك هنا تشغيل العروض أو إيقافها. العروض الفعّالة تُطبَّق تلقائياً على السلة في نقطة البيع بنفس طريقة تطبيق الويب. إنشاء العروض الجديدة يتم حالياً من تطبيق الويب.", fontSize = 12.sp, color = cs.onSurfaceVariant)
        if (err != null) Text(err!!, color = cs.error, fontSize = 12.sp)
        if (list.isEmpty()) Text("لا توجد عروض.", color = cs.onSurfaceVariant, fontSize = 13.sp)
        list.forEach { p ->
            val st = promoStatus(p)
            val names = p.optJSONArray("productNames")?.let { a -> (0 until a.length()).map { a.optString(it) } }?.takeIf { it.isNotEmpty() } ?: listOf(p.optString("productName"))
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cs.surface).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(names.joinToString(" / "), fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    val detail = when (p.optString("kind")) {
                        "discount", "qty_discount" -> (if (p.optString("kind") == "qty_discount") "عند ${p.optInt("buyQty")} قطعة: " else "") +
                            "خصم " + p.optDouble("discountValue", 0.0).let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } + (if (p.optString("discountType") == "amount") " د.ع" else "%")
                        "bonus_other" -> "اشترِ ${p.optInt("buyQty")} وخذ ${p.optInt("getQty")} من ${p.optString("rewardProductName")}"
                        else -> "اشترِ ${p.optInt("buyQty")} وخذ ${p.optInt("getQty")}"
                    }
                    Text((KIND[p.optString("kind")] ?: p.optString("kind")) + " · " + detail, fontSize = 12.sp, color = cs.onSurfaceVariant)
                    Text(when (st) { "running" -> "يعمل الآن"; "scheduled" -> "مجدول"; "expired" -> "منتهٍ"; else -> "موقوف" } +
                        (if (p.optString("startDate").isNotEmpty() || p.optString("endDate").isNotEmpty()) " · " + p.optString("startDate").take(10) + " ← " + p.optString("endDate").take(10) else ""),
                        fontSize = 11.sp, color = if (st == "running") cs.primary else cs.onSurfaceVariant)
                }
                Switch(checked = p.optBoolean("active", true), onCheckedChange = { on ->
                    scope.launch {
                        try {
                            val tx = Tx(session).init(); val s2 = tx.settings()
                            val a = s2.optJSONArray("promotions") ?: JSONArray()
                            for (i in 0 until a.length()) { val x = a.optJSONObject(i); if (x?.optString("id") == p.optString("id")) x.put("active", on).put("updatedAt", isoNow()) }
                            tx.settingsChanged(); tx.commit(); onChanged()
                        } catch (e: Exception) { err = e.message }
                    }
                })
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}
