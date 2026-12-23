package com.mufakir.nativeapp

import androidx.compose.ui.zIndex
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
import androidx.compose.material3.Switch
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.Backup
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.DeleteSweep
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.EventBusy
import androidx.compose.material.icons.filled.FactCheck
import androidx.compose.material.icons.filled.FileDownload
import androidx.compose.material.icons.filled.HourglassBottom
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Devices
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
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import kotlinx.coroutines.launch
import androidx.compose.runtime.CompositionLocalProvider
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
fun AppRoot(session: Session, theme: AppTheme, onTheme: (AppTheme) -> Unit, onLogout: () -> Unit) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var summary by remember(session.uid) { mutableStateOf<StoreSummary?>(null) }
    var loadErr by remember(session.uid) { mutableStateOf<String?>(null) }
    var loading by remember(session.uid) { mutableStateOf(true) }
    var reload by remember { mutableIntStateOf(0) }
    var sub by remember { mutableStateOf<String?>(null) }
    androidx.compose.runtime.SideEffect {
        val st = summary?.settingsRaw
        AppFlags.expiryOn = st?.optBoolean("enableProductExpiry", false) == true
        AppFlags.expiryWarnDays = st?.optInt("expiryWarnDays", 30)?.takeIf { it > 0 } ?: 30
        AppFlags.usdOn = st?.optBoolean("enableUsdPricing", false) == true
        AppFlags.usdRate = st?.optDouble("usdRate", 0.0) ?: 0.0
        AppFlags.invoices = summary?.invoicesList ?: emptyList()
    }
    var preload by remember { mutableStateOf<Preload?>(null) }
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var activeShift by remember(session.uid) { mutableStateOf(ShiftPrefs.get(ctx, session.uid)) }
    LaunchedEffect(summary) {
        val sm = summary
        val id = ShiftPrefs.get(ctx, session.uid)
        if (sm != null && id != null && sm.shiftsList.none { it.id == id && it.active }) ShiftPrefs.set(ctx, session.uid, null)
        activeShift = ShiftPrefs.get(ctx, session.uid)
    }
    val roleInit = remember(session.uid) { Roles.load(ctx, session.uid) }
    var role by remember(session.uid) { mutableStateOf(roleInit.first) }
    var supId by remember(session.uid) { mutableStateOf(roleInit.second) }
    var roleDialog by remember { mutableStateOf(false) }
    val scope0 = androidx.compose.runtime.rememberCoroutineScope()
    val rset = summary?.settingsRaw ?: org.json.JSONObject()
    val perms = remember(role, supId, rset) { Roles.compute(role, supId, rset) }
    // إن أُلغيت جلسة الدور الحالي من الإعدادات نرجع لجلسة متاحة
    LaunchedEffect(role, rset, session.off) {
        if (summary != null && !Roles.roleAllowed(role, rset, session.off)) {
            val next = if (Roles.roleAllowed(Roles.EMPLOYEE, rset, session.off)) Roles.EMPLOYEE else Roles.ADMIN
            role = next; supId = null; Roles.save(ctx, session.uid, next, null)
        }
    }
    fun tabOk(i: Int) = when (i) { 1 -> perms.can("canSell"); 2 -> perms.can("canAccessInventory"); 3 -> perms.can("canViewCustomers"); else -> true }
    fun subOk(k: String?) = when (k) {
        null -> true
        "invoices" -> perms.can("canViewInvoices")
        "reservations" -> perms.can("canSell")
        "accounting", "expenses", "reports" -> perms.can("canViewReports")
        "shifts" -> perms.can("canAccessShifts") && session.shiftsOn
        "sessions" -> "enableSessions" !in session.off
        "reps" -> perms.can("canManageSalesReps")
        "suppliers" -> perms.can("canAccessInventory") && perms.can("canManageSuppliers")
        "staff", "offers", "backup", "settings", "branches" -> perms.can("canAccessSettings")
        "aiscan" -> perms.can("canAccessInventory")
        else -> true
    }
    LaunchedEffect(perms) { if (!tabOk(tab)) tab = 0; if (!subOk(sub)) sub = null }
    val who = if (role == Roles.SUPERVISOR) Roles.label(role) + ": " + Roles.supervisorName(rset, supId) else Roles.label(role)
    androidx.compose.runtime.SideEffect { Audit.actor = who }
    LaunchedEffect(session.uid) { Audit.prune(session) }
    // وارد الفروع: كل 5 دقائق ننبّه بوجود طلب نقل مخزون جديد (من لم يربط فروعاً يرجع الخادم له فارغاً)
    LaunchedEffect(session.uid) {
        kotlinx.coroutines.delay(20_000)
        while (true) {
            try { val n = BranchApi.inbox(session).count { it.type == "transfer" }; if (n > 0) android.widget.Toast.makeText(ctx, "لديك طلب نقل مخزون بانتظار القبول في «الفروع والمخازن»", android.widget.Toast.LENGTH_LONG).show() } catch (e: Exception) { }
            kotlinx.coroutines.delay(300_000)
        }
    }
    androidx.activity.compose.BackHandler(enabled = sub != null) { sub = null }
    // زر الرجوع: من أي تبويب إلى الرئيسية، ومن الرئيسية «اضغط مرة أخرى للخروج»
    androidx.activity.compose.BackHandler(enabled = sub == null && tab != 0) { tab = 0 }
    var lastBack by remember { mutableStateOf(0L) }
    androidx.activity.compose.BackHandler(enabled = sub == null && tab == 0) {
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) (ctx as? android.app.Activity)?.finish()
        else { lastBack = now; android.widget.Toast.makeText(ctx, "اضغط مرة أخرى للخروج من التطبيق", android.widget.Toast.LENGTH_SHORT).show() }
    }
    // المواد التي طُلب حذفها وتنتظر الاتصال: تُخفى من القوائم
    fun hideDeleted(sm: StoreSummary): StoreSummary { val ids = PendingDeletes.ids(ctx, session.uid); if (ids.isEmpty()) return sm; val k = sm.items.filter { it.id !in ids }; return sm.copy(items = k, products = sm.products - (sm.items.size - k.size)) }
    LaunchedEffect(session.uid, reload) {
        loadErr = null
        val cache = PendingSales.cacheFile(ctx, session.uid)
        // نعرض آخر نسخة محفوظة فوراً ثم نحدّثها من السحابة في الخلفية (بدل انتظار التنزيل في كل دخول)
        var shownCached = false
        if (summary == null && cache.exists()) {
            try { summary = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { hideDeleted(StoreRepo.load(session, cache, cachedOnly = true)) }; shownCached = true } catch (e: Exception) { }
        }
        loading = !shownCached && summary == null
        try { summary = hideDeleted(StoreRepo.load(session, cache)) } catch (e: Exception) { loadErr = "تعذر قراءة بيانات المتجر من السحابة." }
        val sm0 = summary
        val notes = ArrayList<String>()
        if (sm0 != null && !sm0.offline && PendingDeletes.ids(ctx, session.uid).isNotEmpty()) {
            val (n, errs) = PendingDeletes.sync(ctx, session, role)
            if (n > 0) { notes.add("✓ اكتمل حذف $n مادة"); try { summary = hideDeleted(StoreRepo.load(session, cache)) } catch (e: Exception) { } }
            notes.addAll(errs)
        }
        if (sm0 != null && !sm0.offline && PendingSales.count(ctx, session.uid) > 0) {
            val (n, errs) = PendingSales.sync(ctx, session, sm0)
            if (n > 0) { notes.add("✓ أُرسلت $n قائمة محفوظة إلى السحابة"); try { summary = hideDeleted(StoreRepo.load(session, cache)) } catch (e: Exception) { } }
            notes.addAll(errs)
        }
        val sm1 = summary
        if (sm1 != null && sm1.offline) notes.add("⚠ لا يوجد اتصال بالإنترنت — تُعرض آخر بيانات محفوظة (" + localTime(sm1.cachedAt) + ")")
        val pend = PendingSales.count(ctx, session.uid)
        if (pend > 0) notes.add("$pend قائمة محفوظة على الجهاز بانتظار الإنترنت")
        if (notes.isNotEmpty() && loadErr == null) loadErr = notes.joinToString("\n")
        loading = false
    }
    SessionHeartbeat(session, activeShift, who, role, onKicked = onLogout)
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                NAV.forEachIndexed { i, item ->
                    if (tabOk(i)) NavigationBarItem(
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
            AnnouncementsBell(Modifier.align(Alignment.TopStart).padding(top = 4.dp, start = 6.dp).zIndex(5f))
            PendingSyncChip(session, role, reload, summary, onSyncNow = { reload++ }, modifier = Modifier.align(Alignment.TopCenter).padding(top = 4.dp).zIndex(5f))
            CompositionLocalProvider(LocalPerms provides perms, LocalRole provides role) {
            when (tab) {
                0 -> HomeScreen(session, summary, loading, loadErr, onRefresh = { reload++ }, onGo = { if (it == 5) { tab = 4; sub = "reports" } else tab = it })
                1 -> PosScreen(session, summary, summary?.items ?: emptyList(), summary?.customersList ?: emptyList(), summary?.reps ?: emptyList(), activeShift, onOpenShifts = { tab = 4; sub = "shifts" }, onSold = { reload++ }, preload = preload, onPreloadUsed = { preload = null }, onAdded = { reload++ })
                2 -> InventoryScreen(session, summary?.items ?: emptyList(), loading, onSaved = { reload++ }, promotions = summary?.settingsRaw?.optJSONArray("promotions"), serialsOn = summary?.settingsRaw?.optBoolean("enableSerialNumbers", false) == true, settings = summary?.settingsRaw)
                3 -> DebtsScreen(session, summary?.customersList ?: emptyList(), summary?.invoicesList ?: emptyList(), summary?.paymentsList ?: emptyList(), summary?.debtEntries ?: emptyList(), loading, onChanged = { reload++ }, shiftName = (summary?.shiftsList ?: emptyList()).associate { it.id to it.openedBy })
                else -> if (sub == "branches") BranchesScreen(session, summary, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "aiscan") AiScanScreen(session, summary, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "offers") OffersScreen(session, summary, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "suppliers") SuppliersScreen(session, summary, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "sessions") SessionsScreen(session, summary, isAdmin = role == Roles.ADMIN, canTerminate = perms.can("canEndRemoteSessions"), onBack = { sub = null }, onLogout = onLogout, onChanged = { reload++ }) else if (sub == "settings") SettingsScreen(session, summary, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "reps") RepsScreen(session, summary, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "staff") EmployeesScreen(session, summary, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "reservations") ReservationsScreen(session, summary, onBack = { sub = null }, onToPos = { preload = it; tab = 1 }, onChanged = { reload++ }) else if (sub == "accounting") AccountingScreen(session, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "expenses") ExpensesScreen(session, summary, activeShift, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "reports") ReportsScreen(summary, onBack = { sub = null }) else if (sub == "shifts") ShiftsScreen(session, summary, activeShift, onBack = { sub = null }, onChanged = { activeShift = ShiftPrefs.get(ctx, session.uid); reload++ }) else if (sub == "backup") BackupScreen(session, summary?.items ?: emptyList(), onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "update") UpdateScreen(onBack = { sub = null }) else if (sub == "trash") TrashScreen(session, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "stocktake") StocktakeScreen(session, summary?.items ?: emptyList(), onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "expiry") ExpiryScreen(summary, onBack = { sub = null }) else if (sub == "labels") LabelsScreen(session, summary, onBack = { sub = null }) else if (sub == "dataio") DataIoScreen(session, summary, onBack = { sub = null }, onChanged = { reload++ }) else if (sub == "aging") AgingScreen(session, summary, onBack = { sub = null }) else if (sub == "invoices") InvoicesScreen(session, summary?.invoicesList ?: emptyList(), onBack = { sub = null }, onChanged = { reload++ }, store = summary?.storeTitle?.ifEmpty { null } ?: session.storeName, footer = summary?.settingsRaw?.optString("invoiceFooterNote") ?: "") else MoreScreen(theme, onTheme, onLogout, perms, who, onSwitchRole = { roleDialog = true },
                    bioOn = if (role == Roles.SUPERVISOR && supId != null && AppLock.available(ctx)) Roles.hasBio(ctx, rset, supId) else null,
                    onBio = { want ->
                        val a = ctx as? androidx.fragment.app.FragmentActivity
                        if (a != null && supId != null) AppLock.prompt(a, "تأكيد البصمة", {
                            scope0.launch { try { StaffRepo.setSupervisorBio(session, supId!!, Roles.bioId(ctx), "هاتف أندرويد", want); reload++ } catch (e: Exception) { } }
                        })
                    }, shiftsOn = session.shiftsOn, sessionsOn = "enableSessions" !in session.off, onOpen = { sub = it })
            }
            }
        }
    }
    UpdatePrompt(onOpenScreen = { tab = 4; sub = "update" })
    if (roleDialog) RoleSwitchDialog(session, rset, role, onDone = { r, sid ->
        role = r; supId = sid; Roles.save(ctx, session.uid, r, sid); roleDialog = false
    }, onClose = { roleDialog = false })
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

private fun fmt(v: Double): String = java.text.NumberFormat.getInstance(java.util.Locale.US).format(Math.round(v))

@Composable
private fun HomeScreen(
    session: Session, sm: StoreSummary?, loading: Boolean, err: String?,
    onRefresh: () -> Unit, onGo: (Int) -> Unit,
) {
    val cs = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
        Spacer(Modifier.height(16.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).clip(CircleShape).background(cs.primary), contentAlignment = Alignment.Center) {
                Text(session.displayName.take(1).ifEmpty { "م" }, color = cs.onPrimary, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            }
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text("مرحباً، " + session.displayName, fontSize = 12.sp, color = cs.onSurfaceVariant)
                Text(session.storeName.ifEmpty { "متجري" }, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
            }
            IconButton(onClick = onRefresh) { Icon(Icons.Filled.Refresh, "تحديث", tint = cs.onSurfaceVariant) }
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
                if (loading && sm == null) {
                    CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 3.dp, color = cs.primary)
                } else {
                    Text(fmt(sm?.todayTotal ?: 0.0) + " د.ع", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = cs.onPrimaryContainer)
                    Spacer(Modifier.height(4.dp))
                    Text("${sm?.todayCount ?: 0} قائمة اليوم", fontSize = 12.sp, color = cs.onPrimaryContainer)
                }
            }
        }
        if (err != null) {
            Spacer(Modifier.height(10.dp))
            Text(err, fontSize = 12.sp, color = cs.error)
        }
        Spacer(Modifier.height(14.dp))

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            QuickAction("بيع جديد", Icons.Filled.ShoppingCart, cs.primaryContainer, cs.onPrimaryContainer, Modifier.weight(1f)) { onGo(1) }
            QuickAction("المخزن", Icons.Filled.Inventory2, cs.secondaryContainer, cs.onSecondaryContainer, Modifier.weight(1f)) { onGo(2) }
            QuickAction("الديون", Icons.Filled.People, cs.tertiaryContainer, cs.onTertiaryContainer, Modifier.weight(1f)) { onGo(3) }
            QuickAction("التقارير", Icons.Filled.BarChart, cs.errorContainer, cs.onErrorContainer, Modifier.weight(1f)) { onGo(5) }
        }
        Spacer(Modifier.height(14.dp))

        if (sm != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Chip("${sm.products} مادة", cs.secondaryContainer, cs.onSecondaryContainer)
                if (sm.lowStock > 0) Chip("${sm.lowStock} نافدة", cs.errorContainer, cs.onErrorContainer)
                Chip("${sm.debtors} مدين", cs.tertiaryContainer, cs.onTertiaryContainer)
            }
            Spacer(Modifier.height(8.dp))
            Text("إجمالي الديون: " + fmt(sm.totalDebt) + " د.ع", fontSize = 12.sp, color = cs.onSurfaceVariant)
            Spacer(Modifier.height(14.dp))
        }

        Card(
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = cs.surface),
            border = BorderStroke(1.dp, cs.outline.copy(alpha = 0.5f)),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("آخر القوائم", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
                }
                val list = sm?.recent ?: emptyList()
                if (list.isEmpty()) {
                    Text(if (loading) "جارٍ التحميل…" else "لا توجد قوائم بعد", fontSize = 12.sp, color = cs.onSurfaceVariant, modifier = Modifier.padding(vertical = 12.dp))
                }
                list.forEach { r -> InvoiceRow(if (r.cash) "نقدي" else "آجل", r.title, r.date, fmt(r.total), r.cash) }
            }
        }
        Spacer(Modifier.height(16.dp))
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

private data class Section(val label: String, val icon: ImageVector, val key: String = "")

@Composable
private fun MoreScreen(theme: AppTheme, onTheme: (AppTheme) -> Unit, onLogout: () -> Unit, perms: Perms, who: String, onSwitchRole: () -> Unit, bioOn: Boolean?, onBio: (Boolean) -> Unit, shiftsOn: Boolean, sessionsOn: Boolean = true, onOpen: (String) -> Unit) {
    val cs = MaterialTheme.colorScheme
    val allSections = listOf(
        Section("سجل القوائم والفواتير", Icons.Filled.Receipt, "invoices"),
        Section("جرد المخزون", Icons.Filled.FactCheck, "stocktake"),
        Section("تنبيهات الصلاحية", Icons.Filled.EventBusy, "expiry"),
        Section("ملصقات الباركود", Icons.Filled.QrCode2, "labels"),
        Section("أعمار الديون والتذكير", Icons.Filled.HourglassBottom, "aging"),
        Section("التصدير والاستيراد", Icons.Filled.FileDownload, "dataio"),
        Section("سلة المحذوفات", Icons.Filled.DeleteSweep, "trash"),
        Section("الحجوزات", Icons.Filled.Inbox, "reservations"),
        Section("المحاسبة", Icons.Filled.Calculate, "accounting"),
        Section("المصاريف والواردات", Icons.Filled.Payments, "expenses"),
        Section("الأرباح والتقارير", Icons.Filled.BarChart, "reports"),
        Section("الشفتات", Icons.Filled.Schedule, "shifts"),
        Section("الموظفون والحضور", Icons.Filled.Badge, "staff"),
        Section("المندوبون", Icons.Filled.Groups, "reps"),
        Section("العروض والخصومات", Icons.Filled.LocalOffer, "offers"),
        Section("الموردون", Icons.Filled.LocalShipping, "suppliers"),
        Section("الفروع والمخازن", Icons.Filled.Storefront, "branches"),
        Section("قراءة فاتورة بالذكاء الاصطناعي", Icons.Filled.AutoAwesome, "aiscan"),
        Section("النسخ الاحتياطي والاستعادة", Icons.Filled.Backup, "backup"),
        Section("الأجهزة المتصلة", Icons.Filled.Devices, "sessions"),
        Section("التحديثات", Icons.Filled.SystemUpdate, "update"),
        Section("الإعدادات", Icons.Filled.Settings, "settings"),
    )
    val sections = allSections.filter { sec ->
        when (sec.key) {
            "invoices" -> perms.can("canViewInvoices")
            "reservations" -> perms.can("canSell")
            "accounting", "expenses", "reports", "aging" -> perms.can("canViewReports")
            "stocktake", "expiry", "labels" -> perms.can("canAccessInventory")
            "trash", "dataio" -> perms.can("canAccessSettings")
            "shifts" -> perms.can("canAccessShifts") && shiftsOn
            "sessions" -> sessionsOn
            "reps" -> perms.can("canManageSalesReps")
            "suppliers" -> perms.can("canAccessInventory") && perms.can("canManageSuppliers")
            "staff", "offers", "backup", "settings", "branches" -> perms.can("canAccessSettings")
            "aiscan" -> perms.can("canAccessInventory")
            else -> true
        }
    }
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
        Spacer(Modifier.height(20.dp))
        Text("المزيد", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = cs.onBackground)
        Spacer(Modifier.height(16.dp))
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.primaryContainer).clickable { onSwitchRole() }.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("الجلسة الحالية", fontSize = 11.sp, color = cs.onPrimaryContainer)
                Text(who, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = cs.onPrimaryContainer)
            }
            Text("تبديل", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = cs.primary)
        }
        if (bioOn != null) {
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.surface).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("بصمة المشرف على هذا الجهاز", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
                    Text("اختياري: دخول جلسة المشرف بالبصمة. كلمة السر تبقى الأساس.", fontSize = 11.sp, color = cs.onSurfaceVariant)
                }
                Switch(checked = bioOn, onCheckedChange = { onBio(it) })
            }
        }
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
        val lctx = androidx.compose.ui.platform.LocalContext.current
        var lockOn by remember { mutableStateOf(AppLock.enabled(lctx)) }
        var lockMsg by remember { mutableStateOf<String?>(null) }
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.surface).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("قفل التطبيق بالبصمة", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onSurface)
                Text(lockMsg ?: "يطلب بصمتك أو قفل الشاشة عند فتح التطبيق", fontSize = 11.sp, color = if (lockMsg != null) cs.error else cs.onSurfaceVariant)
            }
            Switch(checked = lockOn, onCheckedChange = { want ->
                if (want && !AppLock.available(lctx)) lockMsg = "لا توجد بصمة أو قفل شاشة مفعّل في هذا الهاتف."
                else { lockMsg = null; AppLock.setEnabled(lctx, want); lockOn = want }
            })
        }
        Spacer(Modifier.height(12.dp))
        Text("الأقسام", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = cs.onSurfaceVariant)
        Spacer(Modifier.height(8.dp))
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(cs.surface)) {
            sections.forEachIndexed { i, s ->
                Row(Modifier.fillMaxWidth().clickable { if (s.key.isNotEmpty()) onOpen(s.key) }.padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(36.dp).clip(RoundedCornerShape(12.dp)).background(cs.primaryContainer), contentAlignment = Alignment.Center) {
                        Icon(s.icon, null, tint = cs.onPrimaryContainer, modifier = Modifier.size(20.dp))
                    }
                    Text(s.label, Modifier.weight(1f).padding(horizontal = 12.dp), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = cs.onSurface)
                    Icon(Icons.Filled.ChevronLeft, null, tint = cs.onSurfaceVariant)
                }
                if (i < sections.lastIndex) Box(Modifier.fillMaxWidth().height(1.dp).background(cs.surfaceVariant))
            }
        }
        Spacer(Modifier.height(16.dp))
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(cs.errorContainer)
                .clickable { onLogout() }.padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Logout, null, tint = cs.onErrorContainer)
            Text("تسجيل الخروج", Modifier.padding(horizontal = 12.dp), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = cs.onErrorContainer)
        }
        Spacer(Modifier.height(24.dp))
    }
}


/** شريحة «تعديلات بانتظار المزامنة»: تُعرض فقط عند وجود قوائم أو عمليات حذف محفوظة على الجهاز، وتفتح تفاصيلها. */
@androidx.compose.runtime.Composable
fun PendingSyncChip(session: Session, role: String, reload: Int, summary: StoreSummary?, onSyncNow: () -> Unit, modifier: Modifier = Modifier) {
    val uid = session.uid
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<String?>(null) }
    var open by remember { mutableStateOf(false) }
    val sales = remember(reload, summary, open) { PendingSales.all(ctx, uid) }
    val dels = remember(reload, summary, open) { PendingDeletes.all(ctx, uid) }
    val n = sales.length() + dels.length()
    // مزامنة تلقائية متكررة ما دام هناك شيء معلّق (لا ننتظر فتح الشاشة أو الضغط على زر)
    androidx.compose.runtime.LaunchedEffect(n > 0, summary != null) {
        while (n > 0) {
            kotlinx.coroutines.delay(15000)
            if (busy) continue
            try {
                var done = 0
                if (PendingDeletes.all(ctx, uid).length() > 0) done += PendingDeletes.sync(ctx, session, role).first
                val sm = summary
                if (sm != null && PendingSales.count(ctx, uid) > 0) done += PendingSales.sync(ctx, session, sm).first
                if (done > 0) onSyncNow()
            } catch (e: Throwable) { if (e is kotlinx.coroutines.CancellationException) throw e }
        }
    }
    if (n == 0) return
    androidx.compose.material3.AssistChip(onClick = { open = true }, modifier = modifier,
        label = { androidx.compose.material3.Text("⏳ $n بانتظار المزامنة", fontSize = 12.sp) })
    if (open) androidx.compose.material3.AlertDialog(
        onDismissRequest = { open = false },
        title = { androidx.compose.material3.Text("التعديلات بانتظار المزامنة ($n)") },
        text = {
            androidx.compose.foundation.layout.Column(Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState())) {
                androidx.compose.material3.Text("محفوظة على جهازك وستُرسل تلقائياً عند توفر الإنترنت.", fontSize = 12.sp)
                for (i in 0 until sales.length()) {
                    val o = sales.getJSONObject(i); val ls = o.optJSONArray("lines")
                    var tot = 0.0; if (ls != null) for (k in 0 until ls.length()) { val x = ls.getJSONObject(k); tot += x.optDouble("qty") * x.optDouble("price") }
                    androidx.compose.material3.Text("• جديد — قائمة بيع (${ls?.length() ?: 0} مادة) ${if (o.optBoolean("credit")) "آجل" else "نقد"} — ${Math.round(tot - o.optDouble("discount", 0.0))} — ${localTime(o.optString("at"))}", fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp))
                }
                result?.let { androidx.compose.material3.Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 8.dp)) }
                for (i in 0 until dels.length()) androidx.compose.material3.Text("• محذوف — مادة «${dels.getJSONObject(i).optString("name")}»", fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp))
            }
        },
        confirmButton = { androidx.compose.material3.TextButton(enabled = !busy, onClick = {
            busy = true; result = "جارٍ المزامنة…"
            scope.launch {
                val t0 = System.currentTimeMillis()
                try {
                    val (d, errs) = PendingDeletes.sync(ctx, session, role)
                    val left = PendingDeletes.all(ctx, uid).length()
                    val sec = (System.currentTimeMillis() - t0) / 1000
                    result = (if (d > 0) "✓ اكتمل حذف $d مادة ($sec ثانية). " else "") + (if (left > 0 && errs.isEmpty()) "تعذّر الاتصال بالسحابة (انتهت المهلة أو انقطع الاتصال) بعد $sec ثانية — حاول مرة أخرى. " else "") + errs.joinToString("\n")
                    if (d > 0 || left == 0) onSyncNow()
                } catch (e: Throwable) { if (e is kotlinx.coroutines.CancellationException) throw e; result = "فشل: " + e.javaClass.simpleName + " — " + (e.message ?: "") }
                busy = false
            }
        }) { androidx.compose.material3.Text(if (busy) "جارٍ…" else "مزامنة الآن") } },
        dismissButton = { androidx.compose.material3.TextButton(onClick = { open = false }) { androidx.compose.material3.Text("إغلاق") } },
    )
}
