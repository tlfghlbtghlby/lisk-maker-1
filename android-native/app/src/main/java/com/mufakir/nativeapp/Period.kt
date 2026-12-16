package com.mufakir.nativeapp

import androidx.compose.foundation.layout.height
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
fun dayStartMs(ymd: String): Long = try { SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(ymd)?.time ?: 0L } catch (e: Exception) { 0L }

/** زر «فترة مخصصة»: يفتح تقويماً لاختيار من تاريخ إلى تاريخ ويرجع النصين yyyy-MM-dd. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CustomRangeChip(from: String, to: String, selected: Boolean, onPick: (String, String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    FilterChip(
        selected = selected, onClick = { open = true },
        leadingIcon = { Icon(Icons.Filled.DateRange, null) },
        label = { Text(if (selected && from.isNotEmpty()) "$from ← $to" else "فترة مخصصة", fontSize = 12.sp) },
    )
    if (open) {
        val st = rememberDateRangePickerState()
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(enabled = st.selectedStartDateMillis != null, onClick = {
                    val a = st.selectedStartDateMillis ?: return@TextButton
                    val b = st.selectedEndDateMillis ?: a
                    onPick(ymdUtc(a), ymdUtc(b)); open = false
                }) { Text("تطبيق") }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text("إلغاء") } },
        ) { DateRangePicker(state = st, modifier = Modifier.height(500.dp)) }
    }
}
