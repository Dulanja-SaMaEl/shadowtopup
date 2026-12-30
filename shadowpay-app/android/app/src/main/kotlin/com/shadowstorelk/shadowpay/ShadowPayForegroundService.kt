package com.shadowstorelk.shadowpay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class ShadowPayForegroundService : Service() {

    companion object {
        const val CHANNEL_ID = "shadowpay_gateway_service"
        const val NOTIF_ID = 4201
        @Volatile
        var isRunning: Boolean = false

        fun start(context: Context) {
            val intent = Intent(context, ShadowPayForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, ShadowPayForegroundService::class.java))
        }
    }

    private var scheduler: ScheduledExecutorService? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        isRunning = true
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notification)
        }

        if (scheduler == null || scheduler!!.isShutdown) {
            scheduler = Executors.newSingleThreadScheduledExecutor()
            // Every 5 minutes: flush offline queue + send battery/online heartbeat
            scheduler!!.scheduleWithFixedDelay({
                try {
                    SyncEngine.flushQueueInternal(applicationContext)
                    SyncEngine.sendHeartbeatInternal(applicationContext)
                } catch (_: Exception) {
                }
            }, 5, 300, TimeUnit.SECONDS)

            // Every 10 minutes: safety-net SMS inbox re-scan so zero SMS are ever missed
            scheduler!!.scheduleWithFixedDelay({
                try {
                    SyncEngine.scanRecentSmsInboxAsync(applicationContext)
                } catch (_: Exception) {
                }
            }, 60, 600, TimeUnit.SECONDS)
        }

        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        scheduler?.shutdownNow()
        scheduler = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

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
            .setContentTitle("ShadowPay LK Active")
            .setContentText("Monitoring eZ Cash & Sri Lankan Bank credits 24/7")
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .setContentIntent(pendingIntent)
            .build()
    }
}
