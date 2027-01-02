package com.shadowstorelk.shadowpay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.IBinder

class ShadowPayForegroundService : Service() {

    companion object {
        const val CHANNEL_ID = "shadowpay_gateway_service"
        const val NOTIF_ID = 4201
        @Volatile
        var isRunning: Boolean = false

        fun start(context: Context) {
            KeepAliveReceiver.scheduleNext(context)
            val intent = Intent(context, ShadowPayForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            KeepAliveReceiver.cancel(context)
            context.stopService(Intent(context, ShadowPayForegroundService::class.java))
        }
    }

    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        registerNetworkReconnectListener()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        isRunning = true
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notification)
        }

        // Schedule Doze-bypass 3-minute AlarmManager keepalive + immediate pulse
        KeepAliveReceiver.scheduleNext(applicationContext)
        SyncEngine.runKeepAlivePulseAsync(applicationContext)

        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        unregisterNetworkReconnectListener()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    /**
     * Instantly flushes offline queue & scans last 6h of missed SMS the exact millisecond
     * 4G mobile data or Wi-Fi reconnects!
     */
    private fun registerNetworkReconnectListener() {
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    if (SyncEngine.isConfigured(applicationContext)) {
                        SyncEngine.runKeepAlivePulseAsync(applicationContext)
                    }
                }
            }
            cm.registerNetworkCallback(req, cb)
            networkCallback = cb
        } catch (_: Exception) {
        }
    }

    private fun unregisterNetworkReconnectListener() {
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            networkCallback?.let { cm.unregisterNetworkCallback(it) }
            networkCallback = null
        } catch (_: Exception) {
        }
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "ShadowPay LK 24/7 Sync",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps eZ Cash & Sri Lankan Bank payment verification active 24/7."
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("ShadowPay LK Active (v1.0.2)")
            .setContentText("Doze-proof 24/7 eZ Cash & Sri Lankan Bank sync running")
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .setContentIntent(pendingIntent)
            .build()
    }
}
