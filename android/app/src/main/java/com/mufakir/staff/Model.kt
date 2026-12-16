package com.mufakir.staff

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.net.NetworkInterface
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** حالة التطبيق والمنطق: ربط الحساب أو العمل بدون ربط، التسجيل بالرمز أو بالوجه مع صورة، طابور الإرسال، ومشاركة الصور على الشبكة. */
class Model(private val ctx: Context, val store: Store) : ShareHost {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val ui = Handler(Looper.getMainLooper())
    var linked by mutableStateOf(store.linked())
    var local by mutableStateOf(store.local)
    var busy by mutableStateOf(false)
    var msg by mutableStateOf<String?>(null)
    var msgOk by mutableStateOf(true)
    var token by mutableStateOf(0)
    var empCount by mutableStateOf(store.emps().size)
    var pendingCount by mutableStateOf(store.pending().length())
    var faceCount by mutableStateOf(store.faces().size)
    var shareOn by mutableStateOf(store.shareOn)
    var sharePort by mutableStateOf(0)
    var photoCount by mutableStateOf(0)
    private var shareFp = ""
    private var server: ShareServer? = null
    private val tracker = FaceTracker()
    @Volatile private var faces: Map<String, FloatArray> = store.faces()
    private var lastSync = 0L
    private var fails = 0
    private var lockUntil = 0L
    private var pinFails = 0
    private var pinLock = 0L
    private val flushLock = Mutex()
    private val recLock = Any()

    val active get() = linked || local
    fun say(t: String, ok: Boolean) { msg = t; msgOk = ok; token++ }
    private fun sayLater(t: String, ok: Boolean) { ui.post { say(t, ok) } }

    private fun unlinkNow(why: String) {
        stopShare(); store.unlink(); linked = false; local = false; empCount = 0; pendingCount = 0; faceCount = 0; faces = emptyMap(); shareOn = false; say(why, false)
    }

    /** يربط الجهاز بالمفتاح؛ يعيد نص الخطأ أو null عند النجاح. */
    suspend fun link(raw: String, pin: String): String? {
        val k = Api.parse(raw) ?: return "المفتاح غير صحيح، انسخه كاملاً"
        if (pin.length < 4) return "رمز المدير 4 أرقام على الأقل"
        val r = Api.call(k, "ping")
        if (!r.optBoolean("ok")) return when (r.optString("error")) {
            "offline" -> "تأكد من اتصال الإنترنت ثم أعد المحاولة"
            "denied" -> "المفتاح غير صالح أو أُوقف"
            "no_gateway" -> "حسابك غير جاهز لهذه الميزة بعد، تواصل مع الدعم"
            else -> "تعذّر الربط، حاول لاحقاً"
        }
        if (!store.saveKey(raw.trim())) return "تعذّر حفظ المفتاح بأمان على هذا الجهاز"
        store.setPin(pin)
        store.local = false; local = false
        linked = true
        sync(true)
        return null
    }

    /** العمل بدون ربط: الموظفون يصلون من البرنامج الرئيسي عبر مشاركة الشبكة، والتسجيلات صور على هذا الجهاز فقط. */
    fun useLocal(pin: String): String? {
        if (pin.length < 4) return "رمز المدير 4 أرقام على الأقل"
        store.setPin(pin); store.local = true; local = true
        return null
    }
    fun leaveLocal() { store.local = false; local = false }

    /** يحدّث قائمة الموظفين؛ بلا force لا يتكرر قبل 30 ثانية. الرد «لم تتغير» صغير جداً. */
    suspend fun sync(force: Boolean) {
        val k = store.loadKey() ?: return
        val now = System.currentTimeMillis()
        if (!force && now - lastSync < 30000) return
        lastSync = now
        val r = Api.call(k, "employees", JSONObject().put("since", store.empAt()))
        if (r.optString("error") == "denied") { unlinkNow("أُوقف ربط هذا الجهاز، اطلب مفتاحاً جديداً من صاحب المحل"); return }
        if (!r.optBoolean("ok") || r.optBoolean("same")) return
        val l = r.optJSONArray("list") ?: return
        if (l.length() == 0) return // لا نمسح القائمة المحلية بسبب رد فارغ
        withContext(Dispatchers.IO) { store.saveEmps(l, r.optString("at")) }
        faces = store.faces(); faceCount = faces.size
        empCount = store.emps().size
    }

    suspend fun flush() {
        flushLock.withLock {
            val k = store.loadKey() ?: return@withLock
            val src = store.pending()
            val keep = JSONArray()
            var stop = false
            for (i in 0 until src.length()) {
                val p = src.getJSONObject(i)
                if (stop) { keep.put(p); continue }
                val r = Api.call(k, "punch", p)
                val e = r.optString("error")
                if (r.optBoolean("ok") || e == "bad_request") continue // نجحت، أو رُفضت نهائياً (موظف محذوف أو تاريخ قديم جداً)
                if (e == "denied") { unlinkNow("أُوقف ربط هذا الجهاز، اطلب مفتاحاً جديداً من صاحب المحل"); return@withLock }
                keep.put(p)
                if (e == "offline") stop = true
            }
            // ما أُضيف أثناء الإرسال لا يضيع: نقرأ الطابور الحالي ونُبقي ما لم يُرسل فقط
            synchronized(recLock) {
                val cur = store.pending()
                for (i in src.length() until cur.length()) keep.put(cur.getJSONObject(i))
                store.savePending(keep)
            }
            pendingCount = keep.length()
        }
    }

    fun resumed() { if (linked) scope.launch { sync(false); if (pendingCount > 0) flush() } }

    /** يسجّل حضوراً أو انصرافاً ويكتب ملف الصورة (أو الملف النصي) ويضيف للطابور إن كان الجهاز مربوطاً. آمن للاستدعاء من أي خيط. */
    private fun record(e: Emp, photo: ByteArray?): Pair<Boolean, String> = synchronized(recLock) {
        val now = System.currentTimeMillis()
        val cal = Calendar.getInstance().apply { timeInMillis = now }
        val date = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(now))
        val hm = SimpleDateFormat("HH:mm", Locale.US).format(Date(now))
        val t = store.today(date)
        val map = t.getJSONObject("map")
        val rec = map.optJSONObject(e.id) ?: JSONObject()
        if (now - rec.optLong("last", 0) < 60000) return true to "${e.name}: سُجّل مسبقاً قبل قليل"
        val hasIn = rec.optString("in").isNotEmpty()
        if (hasIn && rec.optString("out").isNotEmpty()) return false to "${e.name}: سجّلت الحضور والانصراف اليوم مسبقاً"
        val kindIn = !hasIn
        var late = 0
        val sp = e.shiftStart.split(":")
        if (kindIn && sp.size == 2) {
            val a = sp[0].toIntOrNull(); val b = sp[1].toIntOrNull()
            if (a != null && b != null) late = maxOf(0, cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE) - (a * 60 + b) - e.graceMin)
        }
        try {
            store.photos.write(date, Names.build(date, cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), cal.get(Calendar.SECOND), if (kindIn) Names.IN else Names.OUT, e.name, e.ref, late), photo)
        } catch (x: Exception) { return false to "تعذّر حفظ التسجيل على هذا الجهاز، تأكد من وجود مساحة" }
        rec.put(if (kindIn) "in" else "out", hm).put("last", now)
        map.put(e.id, rec)
        store.saveToday(t)
        if (store.linked()) {
            val q = store.pending()
            q.put(JSONObject().put("empId", e.id).put("date", date).put("time", hm).put("kind", if (kindIn) "in" else "out").put("late", late))
            store.savePending(q)
            ui.post { pendingCount = q.length() }
        }
        true to (if (kindIn) "أهلاً ${e.name} — تم تسجيل الحضور $hm" + (if (late > 0) " (تأخير $late د)" else "") else "إلى اللقاء ${e.name} — تم تسجيل الانصراف $hm")
    }

    /** التسجيل بالرمز. الصورة تُلتقط بعد التحقق من الرمز فقط، فلا تُحفظ صورة لرمز خاطئ. */
    suspend fun punch(code: String, cam: PhotoCam?) {
        val now = System.currentTimeMillis()
        if (now < lockUntil) { say("محاولات خاطئة كثيرة، انتظر 10 دقائق", false); return }
        if (code.isEmpty() || busy) return
        busy = true
        try {
            val hit = coroutineScope {
                store.emps().map { e -> async(Dispatchers.Default) { if (e.hash.isNotEmpty() && runCatching { Api.pbkdf2(code, e.salt) }.getOrNull() == e.hash) e else null } }
                    .awaitAll().firstOrNull { it != null }
            }
            if (hit == null) {
                fails++
                if (fails >= 10) { lockUntil = now + 600_000; fails = 0 }
                say("رمز غير صحيح", false)
                if (linked) sync(false) // رمز لموظف جديد؟ تُحدَّث القائمة (لا أكثر من مرة كل 30 ثانية)
                return
            }
            fails = 0
            val photo = cam?.take(ctx)
            val (ok, text) = withContext(Dispatchers.IO) { record(hit, photo) }
            say(text, ok)
            if (linked) scope.launch { flush() }
        } finally { busy = false }
    }

    /** إطار من صفحة الوجه (يُستدعى من خيط الصفحة). يعيد زمن الانتظار قبل الإطار التالي بالميلي ثانية. */
    fun faceFrame(descJson: String, photoUrl: String): String {
        try {
            val a = JSONArray(descJson)
            val d = FloatArray(a.length()) { a.optDouble(it, Double.NaN).toFloat() }
            val id = tracker.feed(d, faces) { i -> store.emps().any { it.id == i } } ?: return "800"
            val e = store.emps().firstOrNull { it.id == id } ?: return "800"
            val b64 = photoUrl.removePrefix("data:image/jpeg;base64,")
            val photo = if (photoUrl.startsWith("data:image/jpeg;base64,") && b64.length < 4_000_000) try { android.util.Base64.decode(b64, android.util.Base64.DEFAULT) } catch (x: Exception) { null } else null
            val (ok, text) = record(e, photo)
            sayLater(text, ok)
            if (linked) ui.post { scope.launch { flush() } }
            return "5000"
        } catch (e: Exception) { return "800" }
    }

    /** رمز المدير: يعيد true إن صحّ، مع إيقاف 10 دقائق بعد 10 محاولات خاطئة. */
    fun checkPin(pin: String): Boolean {
        val now = System.currentTimeMillis()
        if (now < pinLock) return false
        val ok = store.checkPin(pin)
        if (ok) pinFails = 0 else if (++pinFails >= 10) { pinLock = now + 600_000; pinFails = 0 }
        return ok
    }
    fun pinLocked() = System.currentTimeMillis() < pinLock
    fun unlink() { unlinkNow("تم فك ربط هذا الجهاز") }

    // ===== مشاركة الصور على الشبكة المحلية =====
    override fun on() = store.shareOn
    override fun pin() = store.sharePin
    override fun list() = store.photos.list()
    override fun file(month: String, name: String) = store.photos.read(month, name)
    override fun saveEmployees(list: JSONArray?): Int {
        if (store.linked()) throw IllegalStateException("linked") // الجهاز المربوط يأخذ موظفيه من الحساب
        val built = Local.build(list, store.emps())
        store.saveLocalEmps(built)
        ui.post { empCount = built.length(); faceCount = 0 }
        faces = emptyMap()
        return built.length()
    }

    fun applyShare() {
        scope.launch(Dispatchers.Default) {
            if (store.shareOn && server == null) {
                var c = store.certP12()?.let { Cert.load(it) }
                if (c == null) { val made = Cert.create(); store.saveCertP12(made.p12); c = Cert.load(made.p12) }
                if (c != null) {
                    val s = ShareServer(this@Model, c.first)
                    val p = s.start()
                    if (p > 0) { server = s; shareFp = c.second; sharePort = p }
                }
            } else if (!store.shareOn) stopShare()
            shareOn = store.shareOn
            photoCount = store.photos.list().size
        }
    }
    private fun stopShare() { server?.stop(); server = null; sharePort = 0 }
    fun setShare(on: Boolean) {
        store.shareOn = on
        if (on && store.sharePin.isEmpty()) store.sharePin = newPin()
        shareOn = on
        applyShare()
    }
    fun regenPin() { store.sharePin = newPin(); sharePinTick++ }
    var sharePinTick by mutableStateOf(0)
    private fun newPin() = SecureRandom().nextInt(1_000_000).toString().padStart(6, '0')

    /** مفاتيح المشاركة: عنوان:منفذ-رقم سري-بصمة الشهادة، واحد لكل عنوان شبكة للجهاز. */
    fun shareKeys(): List<String> {
        if (!shareOn || sharePort == 0 || shareFp.isEmpty()) return emptyList()
        val ips = try {
            NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }.flatMap { it.inetAddresses.toList() }
                .filterIsInstance<Inet4Address>().map { it.hostAddress ?: "" }.filter { it.isNotEmpty() }
        } catch (e: Exception) { emptyList() }
        return ips.sortedByDescending { it.startsWith("192.168.") }.map { "$it:$sharePort-${store.sharePin}-$shareFp" }
    }
    fun photosPath() = store.photos.path
    fun refreshPhotoCount() { scope.launch(Dispatchers.IO) { photoCount = store.photos.list().size } }
    fun close() { stopShare() }
}
