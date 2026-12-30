package com.shadowstorelk.shadowpay

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class BankNotificationListenerService : NotificationListenerService() {

    private val bankPackageKeywords = listOf(
        "boc",
        "combank",
        "commercial",
        "sampath",
        "vishwa",
        "hnb",
        "peoples",
        "ndb",
        "seylan",
        "frimi",
        "ntb",
        "dfcc",
        "panasia",
        "pabc",
        "unionbank",
        "nsb",
        "cargills",
        "amana",
        "scb",
        "hsbc",
        "genie",
        "ezcash",
        "dialog",
        "mcash",
        "mobitel"
    )

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        if (!SyncEngine.isConfigured(applicationContext)) return

        val pkg = sbn.packageName?.lowercase() ?: return
        if (pkg == applicationContext.packageName) return

        val matchedKeyword = bankPackageKeywords.firstOrNull { pkg.contains(it) } ?: return

        // Strict channel gating before even reading notification body:
        val prefs = applicationContext.getSharedPreferences(SyncEngine.PREFS_NAME, android.content.Context.MODE_PRIVATE)
        val isEzPkg = matchedKeyword == "ezcash" || matchedKeyword == "dialog"
        if (isEzPkg && !prefs.getBoolean("enabledEzcash", false)) return
        if (!isEzPkg && !prefs.getBoolean("enabledBank", false)) return

        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: ""
        val text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim()
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim()
            ?: ""

        val combined = listOf(title, text).filter { it.isNotEmpty() }.joinToString(" - ")
        if (combined.length < 10) return

        SyncEngine.enqueueAndSyncAsync(
            context = applicationContext,
            sender = matchedKeyword.uppercase(),
            rawMessage = combined,
            sourceChannel = "notification",
            receivedAtMs = sbn.postTime
        )
    }
}
