package com.mufakir.nativeapp

import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.fragment.app.FragmentActivity
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONObject

/** صلاحيات الجلسة الحالية (مطابقة لـ RolePermissions في تطبيق الويب). */
class Perms(private val m: Map<String, Boolean>) {
    fun can(key: String): Boolean = m[key] == true
    companion object { val ALL = Perms(Roles.defaults("admin")) }
}

val LocalPerms = compositionLocalOf { Perms.ALL }
/** دور الجلسة الحالية؛ الافتراضي موظف حتى لا تُمنح صلاحية الأدمن بالخطأ. */
val LocalRole = compositionLocalOf { Roles.EMPLOYEE }

object Roles {
    const val EMPLOYEE = "employee"
    const val SUPERVISOR = "supervisor"
    const val ADMIN = "admin"

    private val KEYS = listOf(
        "canSell", "canAddNewProduct", "canEditProductPrice", "canViewInvoices", "canReturnInvoice", "canDeleteInvoice", "canEditInvoice",
        "canViewCustomers", "canViewReports", "canAccessSettings", "canAccessInventory", "canAccessShifts", "canManageShifts", "canConfigureShifts",
        "canManageSalesReps", "canViewCostPrice", "canReceiveDebtPayment", "canManageSuppliers", "canAdjustStock", "canViewEmployeeReports", "canEndRemoteSessions",
    )

    fun label(role: String) = when (role) { ADMIN -> "أدمن"; SUPERVISOR -> "مشرف"; else -> "موظف" }

    /** القيم الافتراضية لكل دور (نفس DEFAULT_*_PERMISSIONS في الويب). */
    fun defaults(role: String): Map<String, Boolean> {
        val m = HashMap<String, Boolean>()
        KEYS.forEach { m[it] = role == ADMIN }
        fun on(vararg k: String) = k.forEach { m[it] = true }
        when (role) {
            SUPERVISOR -> {
                on("canSell", "canAddNewProduct", "canEditProductPrice", "canViewInvoices", "canReturnInvoice", "canEditInvoice", "canViewCustomers",
                    "canAccessInventory", "canAccessShifts", "canManageShifts", "canConfigureShifts", "canManageSalesReps", "canViewCostPrice",
                    "canReceiveDebtPayment", "canManageSuppliers", "canAdjustStock")
            }
            EMPLOYEE -> {
                on("canSell", "canAddNewProduct", "canEditProductPrice", "canViewInvoices", "canAccessInventory", "canAccessShifts", "canManageShifts",
                    "canReceiveDebtPayment", "canManageSuppliers", "canAdjustStock")
            }
        }
        return m
    }

    private fun restrict(base: MutableMap<String, Boolean>, r: JSONObject?) {
        if (r == null) return
        for (k in r.keys()) if (r.optBoolean(k, true) == false && r.has(k)) base[k] = false
    }

    /** الصلاحيات الفعلية: افتراضي الدور + تعديلات الإعدادات + قيود المشرف المحدد. */
    fun compute(role: String, supId: String?, settings: JSONObject): Perms {
        if (role == ADMIN) return Perms(defaults(ADMIN))
        val m = defaults(role).toMutableMap()
        val over = settings.optJSONObject(if (role == SUPERVISOR) "supervisorPermissions" else "employeePermissions")
        if (over != null) for (k in over.keys()) if (over.has(k) && m.containsKey(k)) m[k] = over.optBoolean(k)
        if (role == SUPERVISOR) {
            val sup = supervisors(settings).firstOrNull { it.optString("id") == supId }
            restrict(m, sup?.optJSONObject("permissions"))
            if (sup != null && sup.has("canConfigureShifts") && !sup.optBoolean("canConfigureShifts", true)) m["canConfigureShifts"] = false
        }
        // بدون صلاحية سعر التكلفة تُحجب الأرباح والتقارير تلقائياً
        if (m["canViewCostPrice"] != true) m["canViewReports"] = false
        return Perms(m)
    }

    fun supervisors(settings: JSONObject): List<JSONObject> {
        val a = settings.optJSONArray("supervisors") ?: return emptyList()
        return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
    }

    fun roleAllowed(role: String, settings: JSONObject, off: Set<String> = emptySet()): Boolean = when (role) {
        SUPERVISOR -> settings.optBoolean("enableSupervisor", true) && "enableSupervisor" !in off
        EMPLOYEE -> settings.optBoolean("enableEmployee", true) && "enableEmployee" !in off
        else -> true
    }

    fun load(ctx: Context, uid: String): Pair<String, String?> {
        val sp = ctx.getSharedPreferences("mufakir_role", Context.MODE_PRIVATE)
        return (sp.getString("role_$uid", EMPLOYEE) ?: EMPLOYEE) to sp.getString("sup_$uid", null)
    }
    fun save(ctx: Context, uid: String, role: String, supId: String?) {
        ctx.getSharedPreferences("mufakir_role", Context.MODE_PRIVATE).edit().putString("role_$uid", role).putString("sup_$uid", supId).apply()
    }

    fun bioId(ctx: Context) = "native_" + SessionRepo.deviceId(ctx)

    fun hasBio(ctx: Context, settings: JSONObject, supId: String?): Boolean {
        val sup = supervisors(settings).firstOrNull { it.optString("id") == supId } ?: return false
        val a = sup.optJSONArray("biometrics") ?: return false
        val me = bioId(ctx)
        return (0 until a.length()).any { a.optJSONObject(it)?.optString("id") == me }
    }

    fun supervisorName(settings: JSONObject, supId: String?): String =
        supervisors(settings).firstOrNull { it.optString("id") == supId }?.optString("name")?.ifEmpty { null } ?: "المشرف"

    /** نتيجة التحقق: null = نجاح، وإلا رسالة الخطأ. المعرّف المختار للمشرف يُعاد في supOut. */
    suspend fun verify(session: Session, settings: JSONObject, target: String, secret: String, supId: String?, supOut: (String?) -> Unit): String? {
        val s = secret.trim()
        suspend fun accountPass(): Boolean {
            if (s.isEmpty()) return false
            return try {
                val u = Cloud.getOwnAccount(session.uid, session.pwHash) ?: return false
                Passwords.check(u, s)
            } catch (e: Exception) { false }
        }
        return when (target) {
            EMPLOYEE -> { supOut(null); null }
            SUPERVISOR -> {
                val list = supervisors(settings)
                val chosen = list.firstOrNull { it.optString("id") == supId }
                if (chosen != null) {
                    if (s.isNotEmpty() && (s == chosen.optString("pin").trim() || accountPass())) { supOut(chosen.optString("id")); null }
                    else "الرمز السري غير صحيح للمشرف (" + chosen.optString("name") + ")"
                } else {
                    val matched = list.firstOrNull { it.optString("pin").trim() == s && s.isNotEmpty() }
                    if (matched != null) { supOut(matched.optString("id")); null }
                    else if (s.isNotEmpty() && (s == settings.optString("supervisorPin", "1122").trim() || accountPass())) { supOut(list.firstOrNull()?.optString("id")); null }
                    else "الرمز السري لجلسة المشرف غير صحيح"
                }
            }
            else -> {
                if (s.isEmpty()) "أدخل كلمة مرور الحساب"
                else if (accountPass()) { supOut(null); null }
                else "كلمة مرور الحساب غير صحيحة (يتطلب اتصالاً بالإنترنت)"
            }
        }
    }
}

/** نافذة تبديل الجلسة بين موظف/مشرف/أدمن. */
@Composable
fun RoleSwitchDialog(session: Session, settings: JSONObject, current: String, onDone: (String, String?) -> Unit, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val cs = MaterialTheme.colorScheme
    var target by remember { mutableStateOf(current) }
    var supId by remember { mutableStateOf<String?>(Roles.supervisors(settings).firstOrNull()?.optString("id")) }
    var secret by remember { mutableStateOf("") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val sups = Roles.supervisors(settings)
    val lctx = LocalContext.current
    val act = lctx as? FragmentActivity
    val bioOk = target == Roles.SUPERVISOR && act != null && Roles.hasBio(lctx, settings, supId) && AppLock.available(lctx) && Roles.roleAllowed(Roles.SUPERVISOR, settings, session.off)
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text("تبديل الجلسة", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(Roles.EMPLOYEE, Roles.SUPERVISOR, Roles.ADMIN).filter { Roles.roleAllowed(it, settings, session.off) }.forEach { r ->
                        FilterChip(selected = target == r, onClick = { target = r; err = null; secret = "" }, label = { Text(Roles.label(r)) })
                    }
                }
                if (target == Roles.SUPERVISOR && sups.size > 1) {
                    Row(Modifier.padding(top = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        sups.forEach { sp -> FilterChip(selected = supId == sp.optString("id"), onClick = { supId = sp.optString("id") }, label = { Text(sp.optString("name"), fontSize = 11.sp) }) }
                    }
                }
                if (target != Roles.EMPLOYEE) {
                    OutlinedTextField(
                        secret, { secret = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                        label = { Text(if (target == Roles.ADMIN) "كلمة مرور الحساب" else "الرمز السري للمشرف") },
                        visualTransformation = PasswordVisualTransformation(),
                    )
                }
                if (bioOk) TextButton(onClick = { AppLock.prompt(act!!, "دخول جلسة المشرف", { onDone(Roles.SUPERVISOR, supId) }, { err = it }) }) { Text("الدخول ببصمة هذا الجهاز") }
                err?.let { Text(it, color = cs.error, fontSize = 12.sp) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true; err = null
                scope.launch {
                    var picked: String? = null
                    val e = Roles.verify(session, settings, target, secret, supId) { picked = it }
                    busy = false
                    if (e == null) onDone(target, picked) else err = e
                }
            }) { Text(if (busy) "جارٍ التحقق…" else "تبديل") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onClose) { Text("إلغاء") } },
    )
}
