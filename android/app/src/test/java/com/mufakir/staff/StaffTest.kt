package com.mufakir.staff

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

class StaffTest {
    @Test fun pbkdf2MatchesNode() {
        assertEquals("3313eaa38d8396d7b4094d7f28a97b526b284c40ded58c67aa5ec15e4408034f", Api.pbkdf2("1234", "a1b2c3d4e5f60718"))
    }

    @Test fun namesMatchWindowsFormat() {
        val n = Names.build("2026-12-16", 8, 5, 12, Names.IN, "أحمد: علي/", 1001, 15)
        assertEquals("2026-12-16 08-05-12 حضور أحمد علي (رمز 1001) تأخير 15", n)
        val m = Names.NAME_RE.matchEntire("$n.jpg")!!
        assertEquals("حضور", m.groupValues[5]); assertEquals("1001", m.groupValues[7]); assertEquals("15", m.groupValues[8])
        assertNull(Names.NAME_RE.matchEntire("../x.jpg"))
        assertTrue(Names.build("2026-12-16", 17, 0, 0, Names.OUT, "س", 1002, 0).endsWith("(رمز 1002)"))
    }

    @Test fun photoDirWritesAndListsSafely() {
        val d = createTempDir()
        val p = PhotoDir(d)
        p.write("2026-12-16", "2026-12-16 08-00-00 حضور أ (رمز 1001)", ByteArray(1000) { 1 })
        p.write("2026-12-16", "2026-12-16 17-00-00 انصراف أ (رمز 1001)", null)
        p.write("2026-12-16", "2026-12-16 17-00-01 انصراف ب (رمز 1002)", ByteArray(10)) // صغيرة جداً: نصي
        File(d, "2026-12/غريب.jpg").writeBytes(ByteArray(3))
        File(d, "x").mkdirs()
        val l = p.list()
        assertEquals(3, l.size)
        assertTrue(l[0].endsWith(".jpg")); assertTrue(l[1].endsWith(".txt")); assertTrue(l[2].endsWith(".txt"))
        assertEquals(1000, p.read("2026-12", l[0].substringAfter('/'))!!.size)
        assertNull(p.read("2026-12", "../../etc/passwd"))
        assertNull(p.read("2026-1", l[0].substringAfter('/')))
    }

    @Test fun localEmployeesHashedAndRefsStable() {
        val arr = JSONArray("""[{"id":"e1","name":"أحمد","code":"1234","shiftStart":"8:00","graceMin":10},{"id":"e2","name":"x","code":"","active":true},{"id":"e3","name":"y","code":"55","active":false},{"name":"ز","code":"777"}]""")
        val r1 = Local.build(arr, emptyList())
        assertEquals(2, r1.length())
        val a = r1.getJSONObject(0)
        assertEquals(1001, a.getInt("ref")); assertEquals("p50k", a.getString("alg")); assertEquals(Api.pbkdf2("1234", a.getString("salt")), a.getString("hash"))
        assertFalse(r1.toString().contains("1234")) // الرمز الصريح لا يُحفظ
        assertEquals("777", r1.getJSONObject(1).getString("id"))
        val old = listOf(Emp("e1", "أحمد", 5000, "s", "h", "", 0))
        assertEquals(5000, Local.build(arr, old).getJSONObject(0).getInt("ref"))
        assertEquals(5001, Local.build(arr, old).getJSONObject(1).getInt("ref"))
    }

    private fun vec(seed: Int) = FloatArray(128) { ((it * 31 + seed) % 17) / 17f }

    @Test fun faceTrackerNeedsTwoHitsAndCooldown() {
        var t = 1_000_000L
        val tr = FaceTracker { t }
        val faces = mapOf("a" to vec(1), "b" to vec(7))
        assertNull(tr.feed(vec(1), faces) { true })            // أولى
        t += 800
        assertEquals("a", tr.feed(vec(1), faces) { true })      // ثانية: تسجيل
        t += 800
        assertNull(tr.feed(vec(1), faces) { true }); t += 800
        assertNull(tr.feed(vec(1), faces) { true })             // دقيقة لم تمر
        t += 61_000
        assertNull(tr.feed(vec(1), faces) { true }); t += 800
        assertEquals("a", tr.feed(vec(1), faces) { true })      // بعد دقيقة
        // وجه غريب: لا مطابقة، ويصفّر العدّاد
        val far = FloatArray(128) { 5f }
        t += 61_000
        assertNull(tr.feed(far, faces) { true })
        assertNull(tr.feed(vec(7), faces) { true }); t += 7000  // فاصل أكثر من 6 ثوانٍ: يبدأ العدّ من جديد
        assertNull(tr.feed(vec(7), faces) { true }); t += 500
        assertEquals("b", tr.feed(vec(7), faces) { true })
        // موظف محذوف: لا تسجيل
        t += 61_000; assertNull(tr.feed(vec(1), faces) { false }); t += 100
        assertNull(tr.feed(vec(1), faces) { false })
        assertNull(tr.feed(FloatArray(5), faces) { true })
    }

    @Test fun certAndShareServerEndToEnd() {
        val made = Cert.create()
        val (factory, fp) = Cert.load(made.p12)!!
        assertEquals(made.fp, fp)
        assertEquals(32, fp.length)
        var shareOn = true; var pin = "123456"
        val saved = ArrayList<JSONArray?>()
        val dir = createTempDir(); val photos = PhotoDir(dir)
        photos.write("2026-12-16", "2026-12-16 08-00-00 حضور أحمد (رمز 1001)", ByteArray(900) { 2 })
        val host = object : ShareHost {
            override fun on() = shareOn
            override fun pin() = pin
            override fun list() = photos.list()
            override fun file(month: String, name: String) = photos.read(month, name)
            override fun saveEmployees(list: JSONArray?): Int { saved.add(list); return list?.length() ?: 0 }
        }
        var now = 1_000L
        val srv = ShareServer(host, factory) { now }
        val port = srv.start(18789, "127.0.0.1")
        assertTrue(port >= 18789)
        // نثق بالشهادة فقط إن طابقت بصمتها ما في المفتاح (كما يفعل المستلم)
        var seenFp = ""
        val tm = object : X509TrustManager {
            override fun checkClientTrusted(c: Array<X509Certificate>, a: String) {}
            override fun checkServerTrusted(c: Array<X509Certificate>, a: String) { seenFp = Api.hex(MessageDigest.getInstance("SHA-256").digest(c[0].encoded)).take(32) }
            override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
        }
        val ctx = SSLContext.getInstance("TLS").apply { init(null, arrayOf<TrustManager>(tm), SecureRandom()) }
        fun req(path: String, pinH: String?, method: String = "GET", body: String? = null, ct: String = "application/json"): Pair<Int, ByteArray> {
            val c = URL("https://127.0.0.1:$port$path").openConnection() as HttpsURLConnection
            c.sslSocketFactory = ctx.socketFactory; c.hostnameVerifier = javax.net.ssl.HostnameVerifier { _, _ -> true }
            c.requestMethod = method
            if (pinH != null) c.setRequestProperty("x-pin", pinH)
            if (body != null) { c.doOutput = true; c.setRequestProperty("Content-Type", ct); c.outputStream.use { it.write(body.toByteArray()) } }
            val code = c.responseCode
            val data = (if (code in 200..299) c.inputStream else c.errorStream)?.readBytes() ?: ByteArray(0)
            return code to data
        }
        val (c1, b1) = req("/share/list", "123456")
        assertEquals(200, c1); assertEquals(fp, seenFp)
        val l = JSONArray(String(b1)); assertEquals(1, l.length())
        val enc = URLEncoder.encode(l.getString(0), "UTF-8")
        val (c2, b2) = req("/share/file?name=$enc", "123456")
        assertEquals(200, c2); assertEquals(900, b2.size)
        assertEquals(400, req("/share/file?name=" + URLEncoder.encode("2026-12/../../etc/passwd", "UTF-8"), "123456").first)
        assertEquals(400, req("/share/file?name=" + URLEncoder.encode("2026-12/a/b", "UTF-8"), "123456").first)
        assertEquals(404, req("/share/file?name=" + URLEncoder.encode("2026-12/2026-12-16 09-00-00 حضور س (رمز 9).jpg", "UTF-8"), "123456").first)
        assertEquals(404, req("/other", "123456").first)
        val (c3, b3) = req("/share/employees", "123456", "POST", """{"employees":[{"id":"1","name":"a","code":"1"}]}""")
        assertEquals(200, c3); assertEquals(1, JSONObject(String(b3)).getInt("count")); assertEquals(1, saved.size)
        assertEquals(404, req("/share/employees", "123456", "POST", "{}", "text/plain").first)
        assertEquals("false", JSONObject(String(req("/share/employees", "123456", "POST", "not json").second)).get("ok").toString())
        // مشاركة متوقفة
        shareOn = false; assertEquals(403, req("/share/list", "123456").first); shareOn = true
        // رقم خاطئ 10 مرات ثم القفل حتى مع الرقم الصحيح
        for (i in 1..10) assertEquals(403, req("/share/list", "000000").first)
        assertEquals(429, req("/share/list", "123456").first)
        now += 601_000
        assertEquals(200, req("/share/list", "123456").first)
        assertEquals(403, req("/share/list", null).first)
        srv.stop()
    }
}
