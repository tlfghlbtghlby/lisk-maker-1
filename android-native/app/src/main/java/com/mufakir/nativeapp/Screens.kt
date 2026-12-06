package com.mufakir.nativeapp

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material.icons.filled.Calculate
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Receipt
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class NavItem(val label: String, val icon: ImageVector)

private val NAV = listOf(
    NavItem("الرئيسية", Icons.Filled.Home),
    NavItem("البيع", Icons.Filled.ShoppingCart),
    NavItem("المخزن", Icons.Filled.Inventory2),
    NavItem("الديون", Icons.Filled.People),
    NavItem("المزيد", Icons.Filled.Menu),
)

@Composable
fun AppRoot(theme: AppTheme, onTheme: (AppTheme) -> Unit) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                NAV.forEachIndexed { i, item ->
                    NavigationBarItem(
                        selected = tab == i,
                        onClick = { tab = i },
                        icon = { Icon(item.icon, contentDescription = item.label) },
                        label = { Text(item.label, fontSize = 11.sp) },
                    )
                }
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
            when (tab) {
                0 -> HomeScreen(onGo = { tab = it })
                1 -> Placeholder("نقطة البيع", Icons.Filled.ShoppingCart)
                2 -> Placeholder("المواد والمخزن", Icons.Filled.Inventory2)
                3 -> Placeholder("الديون والعملاء", Icons.Filled.People)
                else -> MoreScreen(theme, onTheme)
            }
        }
    }
}

@Composable
private fun Placeholder(title: String, icon: ImageVector) {
    Column(Modifier.fillMaxSize().statusBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Box(Modifier.size(72.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.size(34.dp))
        }
        Spacer(Modifier.height(16.dp))
        Text(title, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground)
        Spacer(Modifier.height(6.dp))
        Text("هذه الشاشة قيد البناء في النسخة الأصلية", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun HomeScreen(onGo: (Int) -> Unit) {
    val cs = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
        Spacer(Modifier.height(16.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).clip(CircleShape).background(cs.primary), contentAlignment = Alignment.Center) {
                Text("أ", color = cs.onPrimary, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            }
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text("مرحباً، أبو علي", fontSize = 12.sp, color = cs.onSurfaceVariant)
                Text("متجر الأمل", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            }
            IconButton(onClick = {}) { Icon(Icons.Filled.Search, "بحث", tint = cs.onSurfaceVariant) }
            IconButton(onClick = {}) { Icon(Icons.Filled.Notifications, "الإشعارات", tint = cs.onSurfaceVariant) }
        }
        Spacer(Modifier.height(16.dp))

        Card(
            shape = RoundedCornerShape(28.dp),
            colors = CardDefaults.cardColors(containerColor = cs.primaryContainer),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(22.dp)) {
                Text("مبيعات اليوم", fontSize = 13.sp, color = cs.onPrimaryContainer)
                Spacer(Modifier.height(4.dp))
                Text("1,284,500 د.ع", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = cs.onPrimaryContainer)
                Spacer(Modifier.height(4.dp))
                Text("+12% عن أمس · 42 قائمة · شفت جارٍ", fontSize = 12.sp, color = cs.onPrimaryContainer)
                Spacer(Modifier.height(14.dp))
                Row(Modifier.fillMaxWidth().height(44.dp), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.Bottom) {
                    val hs = listOf(0.4f, 0.6f, 0.48f, 0.78f, 0.64f, 0.9f, 1f)
                    hs.forEachIndexed { i, h ->
                        Box(
                            Modifier.weight(1f).height((44 * h).dp).clip(RoundedCornerShape(6.dp))
                                .background(if (i == hs.lastIndex) cs.primary else cs.primary.copy(alpha = 0.25f)),
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(14.dp))

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            QuickAction("بيع جديد", Icons.Filled.ShoppingCart, cs.primaryContainer, cs.onPrimaryContainer, Modifier.weight(1f)) { onGo(1) }
            QuickAction("المخزن", Icons.Filled.Inventory2, cs.secondaryContainer, cs.onSecondaryContainer, Modifier.weight(1f)) { onGo(2) }
            QuickAction("الديون", Icons.Filled.People, cs.tertiaryContainer, cs.onTertiaryContainer, Modifier.weight(1f)) { onGo(3) }
            QuickAction("التقارير", Icons.Filled.BarChart, cs.errorContainer, cs.onErrorContainer, Modifier.weight(1f)) { onGo(4) }
        }
        Spacer(Modifier.height(14.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Chip("5 مواد ناقصة", cs.errorContainer, cs.onErrorContainer)
            Chip("3 حجوزات جديدة", cs.tertiaryContainer, cs.onTertiaryContainer)
        }
        Spacer(Modifier.height(14.dp))

        Card(
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = cs.surface),
            border = BorderStroke(1.dp, cs.outline.copy(alpha = 0.5f)),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("آخر القوائم", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
                    Text("عرض الكل", fontSize = 12.sp, color = cs.primary, fontWeight = FontWeight.SemiBold)
                }
                InvoiceRow("نقدي", "قائمة #1042", "قبل 4 دقائق", "45,000", true)
                InvoiceRow("آجل", "قائمة #1041 · محمد صالح", "قبل 19 دقيقة", "120,000", false)
                InvoiceRow("نقدي", "قائمة #1040", "قبل ساعة", "18,500", true)
            }
        }
        Spacer(Modifier.height(8.dp))
        Text("بيانات تجريبية للتصميم — الربط بالسحابة في المرحلة التالية", fontSize = 10.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(vertical = 8.dp))
    }
}

@Composable
private fun QuickAction(label: String, icon: ImageVector, bg: androidx.compose.ui.graphics.Color, fg: androidx.compose.ui.graphics.Color, modifier: Modifier, onClick: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    Column(
        modifier.clip(RoundedCornerShape(20.dp)).background(cs.surface).clickable(onClick = onClick).padding(vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(44.dp).clip(RoundedCornerShape(16.dp)).background(bg), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = fg, modifier = Modifier.size(22.dp))
        }
        Spacer(Modifier.height(8.dp))
        Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface)
    }
}

@Composable
private fun Chip(text: String, bg: androidx.compose.ui.graphics.Color, fg: androidx.compose.ui.graphics.Color) {
    Text(text, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = fg, modifier = Modifier.clip(RoundedCornerShape(14.dp)).background(bg).padding(horizontal = 12.dp, vertical = 8.dp))
}

@Composable
private fun InvoiceRow(kind: String, title: String, time: String, amount: String, cash: Boolean) {
    val cs = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(38.dp).clip(RoundedCornerShape(12.dp)).background(if (cash) cs.primaryContainer else cs.secondaryContainer),
            contentAlignment = Alignment.Center,
        ) { Text(kind, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (cash) cs.onPrimaryContainer else cs.onSecondaryContainer) }
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Text(title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface)
            Text(time, fontSize = 11.sp, color = cs.onSurfaceVariant)
        }
        Text(amount, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
    }
}

private data class Section(val label: String, val icon: ImageVector)

@Composable
private fun MoreScreen(theme: AppTheme, onTheme: (AppTheme) -> Unit) {
    val cs = MaterialTheme.colorScheme
    val sections = listOf(
        Section("سجل القوائم والفواتير", Icons.Filled.Receipt),
        Section("الحجوزات", Icons.Filled.Inbox),
        Section("المحاسبة", Icons.Filled.Calculate),
        Section("الأرباح والتقارير", Icons.Filled.BarChart),
        Section("الشفتات", Icons.Filled.Schedule),
        Section("الموظفون والحضور", Icons.Filled.Badge),
        Section("المندوبون", Icons.Filled.Groups),
        Section("العروض والخصومات", Icons.Filled.LocalOffer),
        Section("الموردون", Icons.Filled.LocalShipping),
        Section("الإعدادات", Icons.Filled.Settings),
    )
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
        Spacer(Modifier.height(20.dp))
        Text("المزيد", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        Spacer(Modifier.height(16.dp))
        Text("المظهر", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
        Spacer(Modifier.height(8.dp))
        AppTheme.values().forEach { t ->
            val sel = t == theme
            Row(
                Modifier.fillMaxWidth().padding(bottom = 8.dp).clip(RoundedCornerShape(18.dp))
                    .background(if (sel) cs.primaryContainer else cs.surface)
                    .clickable { onTheme(t) }.padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = sel, onClick = { onTheme(t) })
                Column(Modifier.weight(1f)) {
                    Text(t.label, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = if (sel) cs.onPrimaryContainer else cs.onSurface)
                    Text(t.hint, fontSize = 11.sp, color = if (sel) cs.onPrimaryContainer else cs.onSurfaceVariant)
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        Text("الأقسام", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
        Spacer(Modifier.height(8.dp))
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(cs.surface)) {
            sections.forEachIndexed { i, s ->
                Row(Modifier.fillMaxWidth().clickable { }.padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(36.dp).clip(RoundedCornerShape(12.dp)).background(cs.primaryContainer), contentAlignment = Alignment.Center) {
                        Icon(s.icon, null, tint = cs.onPrimaryContainer, modifier = Modifier.size(20.dp))
                    }
                    Text(s.label, Modifier.weight(1f).padding(horizontal = 12.dp), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface)
                    Icon(Icons.Filled.ChevronLeft, null, tint = cs.onSurfaceVariant)
                }
                if (i < sections.lastIndex) Box(Modifier.fillMaxWidth().height(1.dp).background(cs.surfaceVariant))
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}
