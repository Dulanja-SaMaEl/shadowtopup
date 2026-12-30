package com.shadowstorelk.shadowpay

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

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

        for ((sender, sb) in grouped) {
            SyncEngine.enqueueAndSyncAsync(
                context = context,
                sender = sender,
                rawMessage = sb.toString(),
                sourceChannel = "sms",
                receivedAtMs = receivedMs
            )
        }
    }
}
