package com.shadowstorelk.shadowpay

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val channelName = "com.shadowstorelk.shadowpay/engine"

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName).setMethodCallHandler { call, result ->
            when (call.method) {
                "getDeviceInfo" -> {
                    val model = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
                    result.success(
                        mapOf(
                            "device_name" to model,
                            "device_model" to model,
                            "android_version" to "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})"
                        )
                    )
                }

                "saveConfig" -> {
                    val prefs = getSharedPreferences(SyncEngine.PREFS_NAME, Context.MODE_PRIVATE)
                    val syncToggles = call.argument<Boolean>("syncToggles") ?: false
                    prefs.edit()
                        .putString("serverUrl", call.argument<String>("serverUrl") ?: "https://www.shadowstorelk.com")
                        .putString("deviceToken", call.argument<String>("deviceToken") ?: "")
                        .putString("deviceSecret", call.argument<String>("deviceSecret") ?: "")
                        .putString("merchantName", call.argument<String>("merchantName") ?: "")
                        .putString("planChannels", call.argument<String>("planChannels") ?: "both")
                        .putString("sourceMode", call.argument<String>("sourceMode") ?: "sms_forwarder")
                        .putBoolean("allowedEzcash", call.argument<Boolean>("allowedEzcash") ?: true)
                        .putBoolean("allowedBank", call.argument<Boolean>("allowedBank") ?: true)
                        .putBoolean("enabledEzcash", call.argument<Boolean>("enabledEzcash") ?: true)
                        .putBoolean("enabledBank", call.argument<Boolean>("enabledBank") ?: true)
                        .apply()
                    SyncEngine.sendHeartbeatAsync(applicationContext, syncToggles)
                    result.success(true)
                }

                "refreshFromServer" -> {
                    SyncEngine.sendHeartbeatAsync(applicationContext, false) { data ->
                        runOnUiThread { result.success(data) }
                    }
                }

                "clearConfig" -> {
                    getSharedPreferences(SyncEngine.PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply()
                    result.success(true)
                }

                "startService" -> {
                    ShadowPayForegroundService.start(applicationContext)
                    result.success(true)
                }

                "stopService" -> {
                    ShadowPayForegroundService.stop(applicationContext)
                    result.success(true)
                }

                "getStatus" -> {
                    val smsGranted = checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED &&
                        checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
                    val enabledListeners = Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: ""
                    val notifAccess = enabledListeners.contains(packageName)
                    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                    val battIgnored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        pm.isIgnoringBatteryOptimizations(packageName)
                    } else {
                        true
                    }
                    val (synced, pending, failed) = SyncDatabaseHelper(applicationContext).getCounts()
                    val (battPct, isCharging) = SyncEngine.getBatteryState(applicationContext)

                    result.success(
                        mapOf(
                            "serviceRunning" to ShadowPayForegroundService.isRunning,
                            "smsPermission" to smsGranted,
                            "notificationAccess" to notifAccess,
                            "batteryOptimizationIgnored" to battIgnored,
                            "syncedCount" to synced,
                            "pendingCount" to pending,
                            "failedCount" to failed,
                            "batteryPercent" to battPct,
                            "isCharging" to isCharging
                        )
                    )
                }

                "getLogs" -> {
                    val limit = call.argument<Int>("limit") ?: 100
                    result.success(SyncDatabaseHelper(applicationContext).getRecentLogs(limit))
                }

                "clearLogs" -> {
                    SyncDatabaseHelper(applicationContext).clearAll()
                    result.success(true)
                }

                "syncNow" -> {
                    SyncEngine.flushQueueAsync(applicationContext) { msg ->
                        runOnUiThread { result.success(msg) }
                    }
                }

                "scanInbox" -> {
                    SyncEngine.scanRecentSmsInboxAsync(applicationContext) { msg ->
                        runOnUiThread { result.success(msg) }
                    }
                }

                "requestSmsPermission" -> {
                    val perms = mutableListOf(
                        Manifest.permission.RECEIVE_SMS,
                        Manifest.permission.READ_SMS
                    )
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        perms.add(Manifest.permission.POST_NOTIFICATIONS)
                    }
                    requestPermissions(perms.toTypedArray(), 1001)
                    result.success(true)
                }

                "openNotificationSettings" -> {
                    startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                    result.success(true)
                }

                "requestBatteryOptimization" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        try {
                            val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                                data = Uri.parse("package:$packageName")
                            }
                            startActivity(i)
                        } catch (_: Exception) {
                            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                        }
                    }
                    result.success(true)
                }

                else -> result.notImplemented()
            }
        }
    }
}
