package com.mufakir.staff

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.SecureRandom

/** أسماء ملفات الحضور: نفس صيغة برنامج ويندوز حرفياً حتى يقرأها برنامج المفكر المحاسبي دون تغيير. */
object Names {
    val NAME_RE = Regex("^(\\d{4}-\\d{2}-\\d{2}) (\\d{2})-(\\d{2})-(\\d{2}) (حضور|انصراف) (.*) \\(رمز (.+?)\\)(?: تأخير (\\d+))?\\.(jpg|txt)$")
    val MONTH_RE = Regex("^\\d{4}-\\d{2}$")
    const val IN = "حضور"
    const val OUT = "انصراف"
    private val BAD = Regex("[\\u0000-\\u001f/\\\\?%*:|\"<>]")
    private val SPACES = Regex("[\\s\\u00a0]+")
    fun safe(s: String?) = (s ?: "").replace(BAD, "").replace(SPACES, " ").trim()
    fun build(date: String, hh: Int, mm: Int, ss: Int, kind: String, name: String, ref: Long, late: Int) =
        "$date %02d-%02d-%02d $kind ${safe(name)} (رمز $ref)${if (late > 0) " تأخير $late" else ""}".format(hh, mm, ss)
}

/** مجلد الصور على هذا الجهاز فقط: مجلد لكل شهر، وكل تسجيل ملف باسمه تفاصيله. */
class PhotoDir(private val base: File) {
    val path: String get() = base.absolutePath
    /** صورة حقيقية (بين 500 بايت و3 ميغا) أو ملف نصي فارغ بنفس الاسم حتى لا يضيع التسجيل. */
    fun write(date: String, nameBase: String, jpg: ByteArray?) {
        val dir = File(base, date.substring(0, 7)).also { it.mkdirs() }
        val photo = jpg != null && jpg.size in 501..2_999_999
        File(dir, nameBase + (if (photo) ".jpg" else ".txt")).writeBytes(if (photo) jpg!! else ByteArray(0))
    }
    fun list(): List<String> {
        val out = ArrayList<String>()
        val months = base.listFiles { f -> f.isDirectory && Names.MONTH_RE.matches(f.name) } ?: return out
        for (mo in months.sortedBy { it.name }) for (f in (mo.list() ?: emptyArray()).sorted()) if (Names.NAME_RE.matches(f)) out.add("${mo.name}/$f")
        return out
    }
    fun read(month: String, name: String): ByteArray? {
        if (!Names.MONTH_RE.matches(month) || !Names.NAME_RE.matches(name)) return null
        val f = File(File(base, month), name)
        return if (f.isFile) f.readBytes() else null
    }
}

/** موظفون محليون (بلا ربط): تصلنا الرموز الصريحة من البرنامج الرئيسي عبر المشاركة، فنحفظ تجزئتها فقط. */
object Local {
    private val SHIFT = Regex("^\\d{1,2}:\\d{2}$")
    fun build(list: JSONArray?, old: List<Emp>, rnd: SecureRandom = SecureRandom()): JSONArray {
        var next = maxOf(1000L, old.maxOfOrNull { it.ref } ?: 0L) + 1
        val out = JSONArray()
        if (list == null) return out
        for (i in 0 until list.length()) {
            val o = list.optJSONObject(i) ?: continue
            val code = Names.safe(o.optString("code"))
            if (code.isEmpty() || o.opt("active") == false) continue
            val id = o.optString("id").ifEmpty { code }
            val ref = old.find { it.id == id }?.ref ?: next++
            val salt = Api.hex(ByteArray(8).also { rnd.nextBytes(it) })
            val shift = o.optString("shiftStart")
            out.put(JSONObject().put("id", id).put("name", Names.safe(o.optString("name"))).put("ref", ref).put("salt", salt)
                .put("hash", Api.pbkdf2(code, salt)).put("alg", "p50k")
                .put("shiftStart", if (SHIFT.matches(shift)) shift else "").put("graceMin", o.optInt("graceMin", 0)))
        }
        return out
    }
}

/** مطابقة بصمة الوجه: مسافة إقليدية أقل من 0.5، ومطابقتان متتاليتان لنفس الموظف خلال 6 ثوانٍ، ولا تتكرر له قبل دقيقة. */
object Face {
    fun good(d: FloatArray?) = d != null && d.size == 128 && d.all { it.isFinite() }
    fun best(desc: FloatArray, faces: Map<String, FloatArray>): Pair<String, Double>? {
        var best: Pair<String, Double>? = null
        for ((id, f) in faces) {
            if (!good(f)) continue
            var s = 0.0
            for (i in 0 until 128) { val x = (desc[i] - f[i]).toDouble(); s += x * x }
            val d = Math.sqrt(s)
            if (best == null || d < best.second) best = id to d
        }
        return best
    }
}

class FaceTracker(private val now: () -> Long = { System.currentTimeMillis() }) {
    private var hid = ""
    private var hn = 0
    private var ht = 0L
    private val last = HashMap<String, Long>()
    @Synchronized
    fun feed(desc: FloatArray, faces: Map<String, FloatArray>, known: (String) -> Boolean): String? {
        if (!Face.good(desc)) return null
        val b = Face.best(desc, faces)
        if (b == null || b.second >= 0.5) { hn = 0; return null }
        val t = now()
        if (hid == b.first && t - ht < 6000) hn++ else { hid = b.first; hn = 1 }
        ht = t
        if (hn < 2) return null
        hn = 0
        if (t - (last[b.first] ?: 0L) < 60_000) return null
        if (!known(b.first)) return null
        last[b.first] = t
        return b.first
    }
}
