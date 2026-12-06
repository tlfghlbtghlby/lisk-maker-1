package com.mufakir.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(onLoggedIn: (Session) -> Unit) {
    val cs = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }

    fun submit() {
        if (busy) return
        busy = true; err = null
        scope.launch {
            try {
                onLoggedIn(Auth.login(user, pass))
            } catch (e: Exception) {
                err = e.message ?: "تعذر تسجيل الدخول."
            } finally { busy = false }
        }
    }

    Column(
        Modifier.fillMaxSize().background(cs.background).statusBarsPadding().imePadding()
            .verticalScroll(rememberScrollState()).padding(horizontal = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Spacer(Modifier.height(48.dp))
        Box(Modifier.size(84.dp).clip(RoundedCornerShape(28.dp)).background(cs.primary), contentAlignment = Alignment.Center) {
            Icon(Icons.Filled.Storefront, null, tint = cs.onPrimary, modifier = Modifier.size(42.dp))
        }
        Spacer(Modifier.height(18.dp))
        Text("المفكر المحاسبي", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        Spacer(Modifier.height(4.dp))
        Text("سجّل الدخول إلى متجرك", fontSize = 13.sp, color = cs.onSurfaceVariant)
        Spacer(Modifier.height(28.dp))
        OutlinedTextField(
            value = user, onValueChange = { user = it }, singleLine = true,
            label = { Text("اسم المستخدم أو رقم الهاتف") },
            leadingIcon = { Icon(Icons.Filled.Person, null) },
            shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = pass, onValueChange = { pass = it }, singleLine = true,
            label = { Text("كلمة المرور") },
            leadingIcon = { Icon(Icons.Filled.Lock, null) },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth(),
        )
        if (err != null) {
            Spacer(Modifier.height(12.dp))
            Text(err!!, color = cs.error, fontSize = 13.sp)
        }
        Spacer(Modifier.height(20.dp))
        Button(
            onClick = { submit() }, enabled = !busy && user.isNotBlank() && pass.isNotBlank(),
            shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth().height(54.dp),
        ) {
            if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.5.dp, color = cs.onPrimary)
            else Text("دخول", fontSize = 16.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(16.dp))
        Text("حساب المدير العام يبقى في تطبيق الويب", fontSize = 11.sp, color = cs.onSurfaceVariant)
    }
}
