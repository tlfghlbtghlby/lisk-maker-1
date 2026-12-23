package com.mufakir.nativeapp

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.window.PopupProperties
import org.json.JSONObject

/** إعداد اسم الموظف عند الدين/التسديد: النمط (off/template/manual/both) وقائمة الموظفين الفعّالين. */
class EmpConfig(val mode: String, val names: List<String>)

suspend fun loadEmpConfig(s: Session): EmpConfig {
    val st: JSONObject = try { Tx(s).init().settings() } catch (e: Exception) { JSONObject() }
    val arr = st.optJSONObject("accounting")?.optJSONArray("employees")
    val names = if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
        .filter { it.optBoolean("active", true) && it.optString("name").isNotBlank() }.map { it.optString("name") }
    var m = st.optString("paymentEmployeeMode", "manual").ifEmpty { "manual" }
    if ((m == "template" || m == "both") && names.isEmpty()) m = "manual"
    return EmpConfig(m, names)
}

/** قائمة اختيار قابلة للكتابة والبحث: اضغط السهم أو اكتب لتتصفّى الأسماء. */
@Composable
fun SearchPicker(label: String, value: String, options: List<String>, onPick: (String) -> Unit, modifier: Modifier = Modifier.fillMaxWidth()) {
    var open by remember { mutableStateOf(false) }
    var q by remember { mutableStateOf("") }
    val shown = if (q.isBlank()) options else options.filter { it.contains(q, true) }
    Box(modifier) {
        OutlinedTextField(
            value = if (open) q else value,
            onValueChange = { q = it; open = true },
            label = { Text(label) }, singleLine = true,
            trailingIcon = { IconButton(onClick = { open = !open; q = "" }) { Icon(Icons.Filled.ArrowDropDown, "عرض القائمة") } },
            modifier = Modifier.fillMaxWidth().onFocusChanged { if (it.isFocused) { open = true; q = "" } },
        )
        DropdownMenu(expanded = open && shown.isNotEmpty(), onDismissRequest = { open = false }, properties = PopupProperties(focusable = false)) {
            shown.take(60).forEach { n -> DropdownMenuItem(text = { Text(n) }, onClick = { onPick(n); open = false; q = "" }) }
        }
    }
}

/** حقل اسم الموظف حسب الإعداد: بلا، من القائمة، كتابة، أو اختيار/كتابة. */
@Composable
fun EmployeeField(cfg: EmpConfig?, label: String, value: String, onChange: (String) -> Unit) {
    if (cfg == null || cfg.mode == "off") return
    Column {
        when (cfg.mode) {
            "template" -> SearchPicker(label, value, cfg.names, onChange)
            "both" -> {
                var other by remember { mutableStateOf(false) }
                SearchPicker(label, if (other) "كتابة اسم آخر…" else value, cfg.names + "كتابة اسم آخر…", { v -> if (v == "كتابة اسم آخر…") { other = true; onChange("") } else { other = false; onChange(v) } })
                if (other) OutlinedTextField(value, { onChange(it.take(80)) }, label = { Text("اكتب اسم الموظف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            }
            else -> OutlinedTextField(value, { onChange(it.take(80)) }, label = { Text(label) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
    }
}
