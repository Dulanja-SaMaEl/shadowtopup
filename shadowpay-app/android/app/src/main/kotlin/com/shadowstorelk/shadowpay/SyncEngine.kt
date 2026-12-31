package com.shadowstorelk.shadowpay

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

object SyncEngine {
    const val PREFS_NAME = "shadowpay_native_prefs"
    private val executor = Executors.newSingleThreadExecutor()

    private val BALANCE_REGEX = Regex(
        """\b(?:avail(?:able)?|curr(?:ent)?|new|closing|account|a/c|ez\s*cash)?\s*(?:bal(?:ance)?)\s*(?:avail(?:able)?|curr(?:ent)?|new)?\s*(?:is|:|=|-)?\s*(?:lkr|rs\.?)?\s*[\d,]+(?:\.\d{1,2})?""",
        RegexOption.IGNORE_CASE
    )

    private val PERSONAL_PHONE_REGEX = Regex("""^\+?(?:94|0)?7\d{8}$""")

    fun isPersonalPhoneSender(sender: String): Boolean {
        val clean = sender.replace(Regex("""[\s\-()]"""), "")
        if (clean.isEmpty()) return true
        if (PERSONAL_PHONE_REGEX.matches(clean)) return true
        return Regex("""^\+?\d{7,15}$""").matches(clean)
    }

    fun stripBalance(message: String): String {
        return BALANCE_REGEX.replace(message, "[BAL MASKED]").trim()
    }

    private fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun hmacSha256Hex(secret: String, payload: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(payload.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    fun isConfigured(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val token = prefs.getString("deviceToken", "") ?: ""
        val secret = prefs.getString("deviceSecret", "") ?: ""
        return token.isNotEmpty() && secret.isNotEmpty()
    }

    fun isEzCashAlert(sender: String, message: String): Boolean {
        val s = sender.lowercase()
        val m = message.lowercase()
        return s.contains("ezcash") || s.contains("ez cash") || s.contains("ez-cash") ||
            s == "dialog" || s == "888" || s == "777" || m.contains("ez cash") || m.contains("ezcash")
    }

    fun isChannelEnabledForAlert(context: Context, sender: String, message: String): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val allowEz = prefs.getBoolean("enabledEzcash", false)
        val allowBank = prefs.getBoolean("enabledBank", false)
        if (!allowEz && !allowBank) return false
        val isEz = isEzCashAlert(sender, message)
        return if (isEz) allowEz else allowBank
    }

    fun enqueueAndSyncAsync(
        context: Context,
        sender: String,
        rawMessage: String,
        sourceChannel: String,
        receivedAtMs: Long = System.currentTimeMillis()
    ) {
        val appCtx = context.applicationContext
        val trimmedSender = sender.trim()
        val trimmedMsg = rawMessage.trim()
        if (trimmedMsg.length < 10) return

        // Hard on-device anti-spoofing check for SMS
        if (sourceChannel == "sms" && isPersonalPhoneSender(trimmedSender)) {
            return
        }

        // Strict on-device channel gating (e.g. bank-only or shared-eZCash+bank clients never capture/upload eZ Cash!)
        if (!isChannelEnabledForAlert(appCtx, trimmedSender, trimmedMsg)) {
            return
        }

        // Strip account balance on-device BEFORE persisting or uploading!
        val safeMsg = stripBalance(trimmedMsg)
        val minuteBucket = receivedAtMs / 60000L
        val dedupeKey = sha256Hex("$sourceChannel|$trimmedSender|$safeMsg|$minuteBucket").take(32)

        executor.execute {
            try {
                val db = SyncDatabaseHelper(appCtx)
                db.enqueueAlert(dedupeKey, trimmedSender, safeMsg, sourceChannel, receivedAtMs)
                flushQueueInternal(appCtx)
            } catch (_: Exception) {
            }
        }
    }

    fun flushQueueAsync(context: Context, callback: ((String) -> Unit)? = null) {
        val appCtx = context.applicationContext
        executor.execute {
            val result = flushQueueInternal(appCtx)
            callback?.invoke(result)
        }
    }

    fun flushQueueInternal(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val serverUrl = (prefs.getString("serverUrl", "https://www.shadowstorelk.com") ?: "https://www.shadowstorelk.com").trimEnd('/')
        val deviceToken = prefs.getString("deviceToken", "") ?: ""
        val deviceSecret = prefs.getString("deviceSecret", "") ?: ""
        if (deviceToken.isEmpty() || deviceSecret.isEmpty()) return "Not paired yet."

        val db = SyncDatabaseHelper(context)
        val pending = db.getPendingAlerts(25)
        if (pending.isEmpty()) return "Queue is up to date (0 pending)."

        val itemsArr = JSONArray()
        for (item in pending) {
            val obj = JSONObject().apply {
                put("sender", item.sender)
                put("message", item.message)
                put("source_channel", item.sourceChannel)
                put("received_at", item.receivedAtMs)
            }
            itemsArr.put(obj)
        }
        val payload = JSONObject().put("items", itemsArr).toString()
        val timestamp = System.currentTimeMillis().toString()
        val signature = hmacSha256Hex(deviceSecret, "$timestamp.$payload")

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("$serverUrl/api/v1/gateway/ingest").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15000
                readTimeout = 20000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("X-Device-Token", deviceToken)
                setRequestProperty("X-Timestamp", timestamp)
                setRequestProperty("X-Signature", signature)
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload) }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val respText = stream?.bufferedReader()?.use { it.readText() } ?: "{}"

            if (code in 200..299) {
                val json = JSONObject(respText)
                val results = json.optJSONArray("results")
                var syncedNow = 0
                if (results != null) {
                    for (i in 0 until minOf(results.length(), pending.size)) {
                        val r = results.getJSONObject(i)
                        val st = r.optString("status", "ignored")
                        val kind = r.optString("kind", "")
                        val bankName = r.optString("bank_name", "")
                        val amount = if (r.has("amount")) r.optDouble("amount") else null
                        val ref = r.optString("reference_code", "").ifEmpty { r.optString("trx_id", "") }
                        db.markResult(
                            id = pending[i].id,
                            status = st,
                            kind = kind.ifEmpty { null },
                            bankName = bankName.ifEmpty { null },
                            amount = amount,
                            reference = ref.ifEmpty { null }
                        )
                        if (st == "synced") syncedNow++
                    }
                }
                "Processed ${pending.size} alert(s), $syncedNow newly synced."
            } else {
                for (item in pending) db.incrementRetry(item.id)
                "Server error HTTP $code"
            }
        } catch (e: Exception) {
            for (item in pending) db.incrementRetry(item.id)
            "Offline/Network error: ${e.message}"
        } finally {
            conn?.disconnect()
        }
    }

    fun sendHeartbeatAsync(context: Context, syncToggles: Boolean = false, callback: ((Map<String, Any?>?) -> Unit)? = null) {
        val appCtx = context.applicationContext
        executor.execute {
            val res = sendHeartbeatInternal(appCtx, syncToggles)
            callback?.invoke(res)
        }
    }

    fun getBatteryState(context: Context): Pair<Int, Boolean> {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val pct = if (level >= 0 && scale > 0) (level * 100) / scale else 0
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        return Pair(pct, charging)
    }

    private fun getNetworkType(context: Context): String {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return "offline"
            when {
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"
                else -> "other"
            }
        } catch (_: Exception) {
            "unknown"
        }
    }

    fun sendHeartbeatInternal(context: Context, syncToggles: Boolean = false): Map<String, Any?>? {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val serverUrl = (prefs.getString("serverUrl", "https://www.shadowstorelk.com") ?: "https://www.shadowstorelk.com").trimEnd('/')
        val deviceToken = prefs.getString("deviceToken", "") ?: ""
        val deviceSecret = prefs.getString("deviceSecret", "") ?: ""
        if (deviceToken.isEmpty() || deviceSecret.isEmpty()) return null

        val (pct, charging) = getBatteryState(context)
        val payload = JSONObject().apply {
            put("battery_percent", pct)
            put("is_charging", charging)
            put("network_type", getNetworkType(context))
            put("app_version", "1.0.1")
            put("sync_toggles", syncToggles)
            if (syncToggles) {
                put("enabled_ezcash", prefs.getBoolean("enabledEzcash", true))
                put("enabled_bank", prefs.getBoolean("enabledBank", true))
            }
        }.toString()

        val timestamp = System.currentTimeMillis().toString()
        val signature = hmacSha256Hex(deviceSecret, "$timestamp.$payload")

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("$serverUrl/api/v1/gateway/heartbeat").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15000
                readTimeout = 15000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("X-Device-Token", deviceToken)
                setRequestProperty("X-Timestamp", timestamp)
                setRequestProperty("X-Signature", signature)
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val respText = stream?.bufferedReader()?.use { it.readText() } ?: "{}"

            if (code == 401) {
                return mapOf("success" to false, "deleted" to true, "message" to "Device was removed from Admin.")
            }
            if (code == 403) {
                val errJson = JSONObject(respText)
                return mapOf(
                    "success" to false,
                    "is_revoked" to errJson.optBoolean("is_revoked", true),
                    "message" to errJson.optString("message", "Device revoked by Admin.")
                )
            }
            if (code in 200..299) {
                val json = JSONObject(respText)
                val dev = json.optJSONObject("device")
                val merch = json.optJSONObject("merchant")
                val editor = prefs.edit()
                var allowedEz = prefs.getBoolean("allowedEzcash", true)
                var allowedBk = prefs.getBoolean("allowedBank", true)
                var enabledEz = prefs.getBoolean("enabledEzcash", true)
                var enabledBk = prefs.getBoolean("enabledBank", true)
                var plan = prefs.getString("planChannels", "both") ?: "both"
                var sourceMode = prefs.getString("sourceMode", "sms_forwarder") ?: "sms_forwarder"
                var merchantName = prefs.getString("merchantName", "") ?: ""
                var ezNumber = prefs.getString("ezcashNumber", "") ?: ""
                var isActive = true

                if (merch != null) {
                    plan = merch.optString("plan_channels", plan)
                    sourceMode = merch.optString("source_mode", sourceMode)
                    merchantName = merch.optString("name", merchantName)
                    ezNumber = merch.optString("ezcash_number", ezNumber)
                    isActive = merch.optBoolean("is_active", true)
                    editor.putString("planChannels", plan)
                    editor.putString("sourceMode", sourceMode)
                    editor.putString("merchantName", merchantName)
                    editor.putString("ezcashNumber", ezNumber)
                }
                if (dev != null) {
                    allowedEz = dev.optBoolean("allowed_ezcash", allowedEz)
                    allowedBk = dev.optBoolean("allowed_bank", allowedBk)
                    enabledEz = dev.optBoolean("enabled_ezcash", allowedEz)
                    enabledBk = dev.optBoolean("enabled_bank", allowedBk)
                    editor.putBoolean("allowedEzcash", allowedEz)
                    editor.putBoolean("allowedBank", allowedBk)
                    editor.putBoolean("enabledEzcash", enabledEz)
                    editor.putBoolean("enabledBank", enabledBk)
                }
                editor.apply()

                mapOf(
                    "success" to true,
                    "is_revoked" to false,
                    "deleted" to false,
                    "merchantName" to merchantName,
                    "planChannels" to plan,
                    "sourceMode" to sourceMode,
                    "ezcashNumber" to ezNumber,
                    "isActive" to isActive,
                    "allowedEzcash" to allowedEz,
                    "allowedBank" to allowedBk,
                    "enabledEzcash" to enabledEz,
                    "enabledBank" to enabledBk
                )
            } else {
                null
            }
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    /**
     * Safety net: re-scans the last 30 minutes of the SMS inbox so even if the phone rebooted
     * or lost signal, ZERO eZ Cash or Bank SMS are ever missed!
     */
    fun scanRecentSmsInboxAsync(context: Context, callback: ((String) -> Unit)? = null) {
        val appCtx = context.applicationContext
        executor.execute {
            var scanned = 0
            try {
                val sinceMs = System.currentTimeMillis() - (30 * 60 * 1000L)
                val db = SyncDatabaseHelper(appCtx)
                val cursor = appCtx.contentResolver.query(
                    Uri.parse("content://sms/inbox"),
                    arrayOf("address", "body", "date"),
                    "date >= ?",
                    arrayOf(sinceMs.toString()),
                    "date DESC LIMIT 40"
                )
                cursor?.use {
                    while (it.moveToNext()) {
                        val sender = it.getString(0)?.trim() ?: continue
                        val body = it.getString(1)?.trim() ?: continue
                        val dateMs = it.getLong(2)
                        if (isPersonalPhoneSender(sender) || body.length < 10) continue
                        if (!isChannelEnabledForAlert(appCtx, sender, body)) continue
                        val safeBody = stripBalance(body)
                        val dedupeKey = sha256Hex("sms|$sender|$safeBody|${dateMs / 60000L}").take(32)
                        val rowId = db.enqueueAlert(dedupeKey, sender, safeBody, "sms", dateMs)
                        if (rowId != -1L) scanned++
                    }
                }
                val syncMsg = flushQueueInternal(appCtx)
                callback?.invoke("Scanned inbox ($scanned new). $syncMsg")
            } catch (e: Exception) {
                callback?.invoke("SMS inbox scan skipped: ${e.message}")
            }
        }
    }
}
