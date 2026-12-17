package com.mufakir.nativeapp

import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/** استقبال الإشعارات من الإدارة حتى والتطبيق مغلق (Firebase). الاشتراك في موضوع واحد «all» لكل الأجهزة. */
class PushService : FirebaseMessagingService() {
    override fun onMessageReceived(m: RemoteMessage) {
        // رسائل «إشعار» تعرضها الخدمة وحدها والتطبيق في الخلفية؛ هنا نعرضها فقط والتطبيق مفتوح أو لرسائل البيانات
        val title = m.notification?.title ?: m.data["title"] ?: return
        val body = m.notification?.body ?: m.data["body"] ?: ""
        if (!Announcements.canNotify(this)) return
        Announcements.ensureChannel(this)
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify((m.data["id"] ?: title).hashCode(), NotificationCompat.Builder(this, "announcements").setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title).setContentText(body).setStyle(NotificationCompat.BigTextStyle().bigText(body)).setAutoCancel(true).build())
    }

    companion object {
        fun subscribe() { try { FirebaseMessaging.getInstance().subscribeToTopic("all") } catch (e: Exception) { /* بدون خدمات جوجل: يبقى الجرس يعمل */ } }
    }
}
