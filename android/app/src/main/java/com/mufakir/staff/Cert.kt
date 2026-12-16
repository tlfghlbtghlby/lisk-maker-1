package com.mufakir.staff

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocketFactory

/** شهادة HTTPS ذاتية التوقيع (P-256) تُولَّد على الجهاز بلا مكتبات: المستلم يتحقق من بصمتها الموجودة في مفتاح المشاركة. */
object Cert {
    private val PASS = "mfk-share".toCharArray()
    class Made(val p12: ByteArray, val fp: String)

    private fun len(n: Int): ByteArray = when {
        n < 128 -> byteArrayOf(n.toByte())
        n < 256 -> byteArrayOf(0x81.toByte(), n.toByte())
        else -> byteArrayOf(0x82.toByte(), (n shr 8).toByte(), n.toByte())
    }
    private fun tlv(tag: Int, vararg parts: ByteArray): ByteArray {
        val body = ByteArrayOutputStream().also { o -> parts.forEach { o.write(it) } }.toByteArray()
        return byteArrayOf(tag.toByte()) + len(body.size) + body
    }
    private fun seq(vararg p: ByteArray) = tlv(0x30, *p)
    private fun set(vararg p: ByteArray) = tlv(0x31, *p)
    private fun oid(s: String): ByteArray {
        val a = s.split('.').map { it.toInt() }
        val out = ArrayList<Byte>().apply { add((a[0] * 40 + a[1]).toByte()) }
        for (n in a.drop(2)) {
            val b = ArrayList<Int>().apply { add(n and 127) }
            var v = n shr 7
            while (v != 0) { b.add(0, (v and 127) or 128); v = v shr 7 }
            b.forEach { out.add(it.toByte()) }
        }
        return tlv(0x06, out.toByteArray())
    }
    private fun int(buf: ByteArray): ByteArray {
        var b = buf
        while (b.size > 1 && b[0].toInt() == 0 && (b[1].toInt() and 128) == 0) b = b.copyOfRange(1, b.size)
        if ((b[0].toInt() and 128) != 0) b = byteArrayOf(0) + b
        return tlv(0x02, b)
    }
    private fun utc(d: Date) = tlv(0x17, SimpleDateFormat("yyMMddHHmmss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(d).toByteArray())

    fun create(days: Int = 3650): Made {
        val kp = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        val algo = seq(oid("1.2.840.10045.4.3.2"))
        val name = seq(set(seq(oid("2.5.4.3"), tlv(0x0c, "Staff Attendance Share".toByteArray()))))
        val serial = ByteArray(16).also { SecureRandom().nextBytes(it) }.also { it[0] = (it[0].toInt() and 0x7f).toByte() }
        val start = Date(System.currentTimeMillis() - 3_600_000)
        val end = Date(System.currentTimeMillis() + days * 86_400_000L)
        val ext = tlv(0xa3, seq(
            seq(oid("2.5.29.19"), tlv(0x04, seq())),
            seq(oid("2.5.29.17"), tlv(0x04, seq(tlv(0x82, "localhost".toByteArray())))),
        ))
        val tbs = seq(tlv(0xa0, int(byteArrayOf(2))), int(serial), algo, name, seq(utc(start), utc(end)), name, kp.public.encoded, ext)
        val sig = Signature.getInstance("SHA256withECDSA").apply { initSign(kp.private); update(tbs) }.sign()
        val der = seq(tbs, algo, tlv(0x03, byteArrayOf(0) + sig))
        val cert = CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(der)) as X509Certificate
        val ks = KeyStore.getInstance("PKCS12").apply { load(null, null); setKeyEntry("k", kp.private, PASS, arrayOf(cert)) }
        val out = ByteArrayOutputStream().also { ks.store(it, PASS) }.toByteArray()
        return Made(out, fingerprint(cert))
    }

    /** أول 32 خانة hex من SHA-256 لشهادة DER، وهي البصمة الموجودة في مفتاح المشاركة. */
    fun fingerprint(c: X509Certificate): String = Api.hex(MessageDigest.getInstance("SHA-256").digest(c.encoded)).take(32)

    /** تعيد null إن كانت الشهادة المحفوظة تالفة أو تنتهي خلال 30 يوماً. */
    fun load(p12: ByteArray): Pair<SSLServerSocketFactory, String>? = try {
        val ks = KeyStore.getInstance("PKCS12").apply { load(ByteArrayInputStream(p12), PASS) }
        val c = ks.getCertificate("k") as X509Certificate
        if (c.notAfter.time < System.currentTimeMillis() + 30 * 86_400_000L) null
        else {
            val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(ks, PASS) }
            val ctx = SSLContext.getInstance("TLS").apply { init(kmf.keyManagers, null, null) }
            ctx.serverSocketFactory to fingerprint(c)
        }
    } catch (e: Exception) { null }
}
