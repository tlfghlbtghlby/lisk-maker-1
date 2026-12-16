package com.mufakir.nativeapp

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DateRangePicker
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDateRangePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private fun ymdUtc(ms: Long): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(ms))

/** بداية اليوم yyyy-MM-dd بتوقيت الجهاز بالميلي ثانية (0 إن كان النص فارغاً أو خاطئاً) */
fun dayStartMs(ymd: String): Long = try { SimpleDateFormat(if (ymd.length > 10) "yyyy-MM-dd HH:mm" else "yyyy-MM-dd", Locale.US).parse(ymd)?.time ?: 0L } catch (e: Exception) { 0L }

private val TIME_OK = Regex("^([01]?\\d|2[0-3]):[0-5]\\d$")
private fun pad(t: String): String = t.trim().let { if (it.indexOf(':') == 1) "0$it" else it }

/** زر «فترة مخصصة»: تقويم لاختيار من تاريخ إلى تاريخ، وتحته وقت البداية والنهاية. يرجع نصين بصيغة yyyy-MM-dd HH:mm. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CustomRangeChip(from: String, to: String, selected: Boolean, onPick: (String, String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    FilterChip(
        selected = selected, onClick = { open = true },
        leadingIcon = { Icon(Icons.Filled.DateRange, null) },
        label = { Text(if (selected && from.isNotEmpty()) "$from ← $to" else "فترة مخصصة", fontSize = 11.sp) },
    )
    if (open) {
        val st = rememberDateRangePickerState()
        var t1 by remember { mutableStateOf(if (from.length > 10) from.substring(11) else "00:00") }
        var t2 by remember { mutableStateOf(if (to.length > 10) to.substring(11) else "23:59") }
        val timesOk = TIME_OK.matches(t1.trim()) && TIME_OK.matches(t2.trim())
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(enabled = st.selectedStartDateMillis != null && timesOk, onClick = {
                    val a = st.selectedStartDateMillis ?: return@TextButton
                    val b = st.selectedEndDateMillis ?: a
                    onPick(ymdUtc(a) + " " + pad(t1), ymdUtc(b) + " " + pad(t2)); open = false
                }) { Text("تطبيق") }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text("إلغاء") } },
        ) {
            Column {
                DateRangePicker(state = st, modifier = Modifier.height(440.dp))
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(t1, { t1 = it.take(5) }, label = { Text("من الساعة") }, singleLine = true, isError = !TIME_OK.matches(t1.trim()), modifier = Modifier.weight(1f))
                    OutlinedTextField(t2, { t2 = it.take(5) }, label = { Text("إلى الساعة") }, singleLine = true, isError = !TIME_OK.matches(t2.trim()), modifier = Modifier.weight(1f))
                }
            }
        }
    }
}
