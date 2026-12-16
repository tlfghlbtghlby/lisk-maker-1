package com.mufakir.staff

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.util.Size
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import kotlin.coroutines.resume

fun hasCameraPermission(c: Context) = ContextCompat.checkSelfPermission(c, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/** كاميرا صامتة تلتقط صورة صغيرة عند كل تسجيل؛ بلا كاميرا أو بلا إذن يعيد null فيُحفظ ملف نصي بنفس الاسم. */
class PhotoCam {
    @Volatile var cap: ImageCapture? = null
    private val exec = Executors.newSingleThreadExecutor()

    suspend fun take(ctx: Context): ByteArray? {
        val ic = cap ?: return null
        return withTimeoutOrNull(3000) {
            suspendCancellableCoroutine { cont ->
                try {
                    ic.takePicture(exec, object : ImageCapture.OnImageCapturedCallback() {
                        override fun onCaptureSuccess(image: ImageProxy) {
                            val r = try { small(image) } catch (e: Exception) { null } finally { image.close() }
                            if (cont.isActive) cont.resume(r)
                        }
                        override fun onError(exception: ImageCaptureException) { if (cont.isActive) cont.resume(null) }
                    })
                } catch (e: Exception) { if (cont.isActive) cont.resume(null) }
            }
        }
    }

    /** JPEG بعرض 480 بكسل وجودة 70، بعد تدويرها لتظهر معتدلة (حجم أقل من 100 كيلوبايت عادة). */
    private fun small(image: ImageProxy): ByteArray? {
        val buf = image.planes[0].buffer
        val raw = ByteArray(buf.remaining()).also { buf.get(it) }
        val bmp = BitmapFactory.decodeByteArray(raw, 0, raw.size) ?: return null
        val m = Matrix().apply { postRotate(image.imageInfo.rotationDegrees.toFloat()) }
        val rot = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
        val w = 480; val h = maxOf(1, (rot.height * w.toFloat() / rot.width).toInt())
        val out = if (rot.width > w) Bitmap.createScaledBitmap(rot, w, h, true) else rot
        return ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.JPEG, 70, it) }.toByteArray()
    }
}

/** يربط الكاميرا الأمامية (وإلا الخلفية) بدورة حياة الشاشة ما دام [enabled]، ويفكّها عند الإيقاف لتتوفر للتعرف على الوجه. */
@Composable
fun rememberPhotoCam(enabled: Boolean): PhotoCam {
    val act = LocalContext.current as ComponentActivity
    val cam = remember { PhotoCam() }
    DisposableEffect(enabled) {
        var provider: ProcessCameraProvider? = null
        var gone = false
        if (enabled) {
            val f = ProcessCameraProvider.getInstance(act)
            f.addListener({
                try {
                    if (gone) return@addListener
                    val p = f.get(); provider = p
                    val sel = when {
                        p.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) -> CameraSelector.DEFAULT_FRONT_CAMERA
                        p.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) -> CameraSelector.DEFAULT_BACK_CAMERA
                        else -> null
                    }
                    if (sel != null) {
                        val ic = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                            .setResolutionSelector(ResolutionSelector.Builder().setResolutionStrategy(ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)).build()).build()
                        p.unbindAll(); p.bindToLifecycle(act, sel, ic); cam.cap = ic
                    }
                } catch (e: Exception) { cam.cap = null }
            }, ContextCompat.getMainExecutor(act))
        }
        onDispose { gone = true; cam.cap = null; try { provider?.unbindAll() } catch (e: Exception) { } }
    }
    return cam
}

private const val HOST = "appassets.androidplatform.net"

/** صفحة التعرف على الوجه من ملفات التطبيق نفسه (بلا إنترنت): تكتشف الوجه وترسل البصمة والصورة، والمطابقة تتم في التطبيق. */
@Composable
fun FaceView(m: Model, modifier: Modifier, onStatus: (String) -> Unit) {
    val ctx = LocalContext.current
    val loader = remember { WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(ctx)).build() }
    AndroidView(modifier = modifier, factory = { c ->
        WebView(c).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            settings.javaScriptEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = object : WebViewClient() {
                // كل ما ليس من ملفات التطبيق يُرفض (لا اتصال بالإنترنت من هذه الصفحة إطلاقاً)
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    loader.shouldInterceptRequest(request.url) ?: WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            }
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    if (request.origin.host == HOST && hasCameraPermission(c)) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request.deny()
                }
            }
            addJavascriptInterface(object {
                @JavascriptInterface fun onFace(desc: String, photo: String): String = m.faceFrame(desc, photo)
                @JavascriptInterface fun status(s: String) { post { onStatus(s) } }
            }, "Android")
            loadUrl("https://$HOST/assets/face.html")
        }
    }, onRelease = { it.removeJavascriptInterface("Android"); it.loadUrl("about:blank"); it.destroy() })
}
