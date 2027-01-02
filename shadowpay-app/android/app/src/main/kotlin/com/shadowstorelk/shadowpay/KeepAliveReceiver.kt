package com.shadowstorelk.shadowpay

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock

/**
 * Doze-bypassing periodic watchdog using AlarmManager.setAndAllowWhileIdle().
 * Fires every 3 minutes even when screen is off overnight on ZTE / Xiaomi / Vivo / Samsung:
 * - Restarts ShadowPayForegroundService if Android killed it
 * - Scans last 6 hours of SMS inbox for any missed payments
 * - Flushes SQLite offline queue
 * - Sends battery/online heartbeat to Shadow Store Hub
 */
class KeepAliveReceiver : BroadcastReceiver() {

    companion object {
        private const val REQ_CODE = 4209
        private const val INTERVAL_MS = 3 * 60 * 1000L // 3 minutes

        fun scheduleNext(context: Context) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            val pi = buildPendingIntent(context)
            val triggerAt = SystemClock.elapsedRealtime() + INTERVAL_MS
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
                } else {
                    am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
                }
            } catch (_: Exception) {
            }
        }

        fun cancel(context: Context) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            try {
                am.cancel(buildPendingIntent(context))
            } catch (_: Exception) {
            }
        }

        private fun buildPendingIntent(context: Context): PendingIntent {
            val i = Intent(context, KeepAliveReceiver::class.java)
            return PendingIntent.getBroadcast(
                context,
                REQ_CODE,
                i,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (!SyncEngine.isConfigured(context)) {
            cancel(context)
            return
        }

        // Re-arm the next Doze-bypass wakeup immediately
        scheduleNext(context)

        // Revive foreground service if Android killed it in the background
        if (!ShadowPayForegroundService.isRunning) {
            try {
                ShadowPayForegroundService.start(context)
            } catch (_: Exception) {
            }
        }

        val pendingResult = goAsync()
        SyncEngine.runKeepAlivePulseAsync(context) {
            try {
                pendingResult.finish()
            } catch (_: Exception) {
            }
        }
    }
}
