package com.mufakir.staff

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import javax.net.ssl.SSLServerSocket
import javax.net.ssl.SSLServerSocketFactory

/** ما يحتاجه الخادم من التطبيق. */
interface ShareHost {
    fun on(): Boolean
    fun pin(): String
    fun list(): List<String>
    fun file(month: String, name: String): ByteArray?
    fun saveEmployees(list: JSONArray?): Int
}

/**
 * مشاركة الصور على الشبكة المحلية بنفس بروتوكول برنامج ويندوز: HTTPS، والرقم السري في الترويسة x-pin،
 * وقفل عنوان بعد 10 محاولات خاطئة لمدة 10 دقائق، ومسارات /share/list و/share/file و/share/employees فقط.
 */
class ShareServer(private val host: ShareHost, private val factory: SSLServerSocketFactory, private val now: () -> Long = { System.currentTimeMillis() }) {
    private class Tries(var n: Int = 0, var until: Long = 0)
    private val tries = ConcurrentHashMap<String, Tries>()
    private val pool = Executors.newFixedThreadPool(6) { r -> Thread(r).also { it.isDaemon = true } }
    @Volatile private var ss: SSLServerSocket? = null
    @Volatile var port = 0; private set

    private fun blocked(k: String) = (tries[k]?.until ?: 0) > now()
    private fun fail(k: String) { val t = tries.getOrPut(k) { Tries() }; synchronized(t) { if (++t.n >= 10) { t.n = 0; t.until = now() + 600_000 } } }
    private fun same(a: String, b: String) = MessageDigest.isEqual(a.toByteArray(), b.toByteArray())

    /** يجرّب المنفذ المفضل ثم العشرة بعده؛ يعيد المنفذ أو 0 عند الفشل. */
    fun start(preferred: Int = 7789, bindHost: String? = null): Int {
        if (ss != null) return port
        for (p in preferred..preferred + 10) {
            try {
                val s = (factory.createServerSocket() as SSLServerSocket).apply {
                    reuseAddress = true
                    enabledProtocols = supportedProtocols.filter { it == "TLSv1.2" || it == "TLSv1.3" }.toTypedArray()
                    bind(if (bindHost == null) InetSocketAddress(p) else InetSocketAddress(bindHost, p))
                }
                ss = s; port = p
                Thread { while (!s.isClosed) { try { val c = s.accept(); pool.execute { handle(c) } } catch (e: Exception) { if (s.isClosed) break } } }.also { it.isDaemon = true }.start()
                return p
            } catch (e: Exception) { /* المنفذ مشغول: التالي */ }
        }
        return 0
    }

    fun stop() { try { ss?.close() } catch (e: Exception) { } ; ss = null; port = 0 }

    private fun readHead(i: InputStream): String? {
        val b = ByteArrayOutputStream()
        var last4 = 0
        while (b.size() < 16384) {
            val c = i.read(); if (c < 0) return null
            b.write(c)
            last4 = (last4 shl 8) or c
            if (last4 == 0x0d0a0d0a) return b.toString("ISO-8859-1")
        }
        return null
    }

    private fun send(s: Socket, code: Int, body: ByteArray = ByteArray(0), type: String = "application/json; charset=utf-8") {
        val o = s.getOutputStream()
        val reason = when (code) { 200 -> "OK"; 400 -> "Bad Request"; 403 -> "Forbidden"; 404 -> "Not Found"; 429 -> "Too Many Requests"; else -> "Error" }
        o.write("HTTP/1.1 $code $reason\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
        o.write(body); o.flush()
    }

    private fun handle(s: Socket) {
        try {
            s.soTimeout = 10_000
            val head = readHead(s.getInputStream()) ?: return
            val lines = head.split("\r\n")
            val rl = lines[0].split(" ")
            if (rl.size < 2) { send(s, 400); return }
            val h = HashMap<String, String>()
            for (l in lines.drop(1)) { val i = l.indexOf(':'); if (i > 0) h[l.substring(0, i).trim().lowercase()] = l.substring(i + 1).trim() }
            val key = "share:" + ((s.remoteSocketAddress as? InetSocketAddress)?.address?.hostAddress ?: "?")
            val pin = host.pin()
            if (!host.on() || pin.isEmpty() || blocked(key)) { send(s, if (blocked(key)) 429 else 403); return }
            if (!same(h["x-pin"] ?: "", pin)) { fail(key); send(s, 403); return }
            val q = rl[1].split("?", limit = 2)
            val path = q[0]
            val method = rl[0]
            if (method == "GET" && path == "/share/list") {
                send(s, 200, JSONArray(host.list()).toString().toByteArray()); return
            }
            if (method == "GET" && path == "/share/file") {
                val name = q.getOrNull(1)?.split("&")?.map { it.split("=", limit = 2) }?.firstOrNull { it[0] == "name" }?.getOrNull(1)
                    ?.let { try { URLDecoder.decode(it, "UTF-8") } catch (e: Exception) { "" } } ?: ""
                val parts = name.split("/")
                if (parts.size != 2 || !Names.MONTH_RE.matches(parts[0]) || !Names.NAME_RE.matches(parts[1])) { send(s, 400); return }
                val data = host.file(parts[0], parts[1])
                if (data == null) send(s, 404) else send(s, 200, data, "application/octet-stream")
                return
            }
            if (method == "POST" && path == "/share/employees" && (h["content-type"] ?: "").startsWith("application/json")) {
                val n = h["content-length"]?.toIntOrNull() ?: -1
                if (n < 0 || n > 4_000_000) return
                val buf = ByteArray(n); var got = 0
                val i = s.getInputStream()
                while (got < n) { val r = i.read(buf, got, n - got); if (r < 0) return; got += r }
                val j = try { JSONObject(String(buf, Charsets.UTF_8)) } catch (e: Exception) { null }
                val out = if (j == null) JSONObject().put("ok", false).put("text", "طلب غير صالح")
                else try { JSONObject().put("ok", true).put("count", host.saveEmployees(j.optJSONArray("employees"))) } catch (e: Exception) { JSONObject().put("ok", false).put("text", "تعذّر") }
                send(s, 200, out.toString().toByteArray()); return
            }
            send(s, 404)
        } catch (e: Exception) { /* اتصال مقطوع أو مهلة */ } finally { try { s.close() } catch (e: Exception) { } }
    }
}
