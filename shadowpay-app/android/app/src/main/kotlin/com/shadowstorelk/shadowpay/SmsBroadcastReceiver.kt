package com.shadowstorelk.shadowpay

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import java.util.concurrent.atomic.AtomicInteger

class SmsBroadcastReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        if (!SyncEngine.isConfigured(context)) return

        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
        if (messages.isEmpty()) return

        // Reassemble multi-part SMS from the same sender
        val grouped = LinkedHashMap<String, StringBuilder>()
        var receivedMs = System.currentTimeMillis()
        for (sms in messages) {
            val sender = sms.displayOriginatingAddress ?: sms.originatingAddress ?: continue
            val body = sms.messageBody ?: continue
            receivedMs = sms.timestampMillis
            grouped.getOrPut(sender) { StringBuilder() }.append(body)
        }
        if (grouped.isEmpty()) return

        // Keep BroadcastReceiver process alive until SQLite save + HTTPS upload finishes (Doze-proof!)
        val pendingResult = goAsync()
        val remaining = AtomicInteger(grouped.size)

        for ((sender, sb) in grouped) {
            SyncEngine.enqueueAndSyncAsync(
                context = context,
                sender = sender,
                rawMessage = sb.toString(),
                sourceChannel = "sms",
                receivedAtMs = receivedMs,
                onDone = {
                    if (remaining.decrementAndGet() == 0) {
                        try {
                            pendingResult.finish()
                        } catch (_: Exception) {
                        }
                    }
                }
            )
        }
    }
}
