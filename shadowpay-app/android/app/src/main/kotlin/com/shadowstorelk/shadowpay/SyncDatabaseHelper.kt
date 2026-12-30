package com.shadowstorelk.shadowpay

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

data class QueuedAlert(
    val id: Long,
    val dedupeKey: String,
    val sender: String,
    val message: String,
    val sourceChannel: String,
    val status: String,
    val kind: String?,
    val bankName: String?,
    val amount: Double?,
    val reference: String?,
    val receivedAtMs: Long,
    val retryCount: Int
)

class SyncDatabaseHelper(context: Context) :
    SQLiteOpenHelper(context, "shadowpay_queue.db", null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS sync_alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                dedupe_key TEXT UNIQUE NOT NULL,
                sender TEXT NOT NULL,
                message TEXT NOT NULL,
                source_channel TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                kind TEXT,
                bank_name TEXT,
                amount REAL,
                reference TEXT,
                received_at_ms INTEGER NOT NULL,
                retry_count INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_sync_status ON sync_alerts(status)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // v1 initial schema
    }

    fun enqueueAlert(
        dedupeKey: String,
        sender: String,
        message: String,
        sourceChannel: String,
        receivedAtMs: Long
    ): Long {
        val db = writableDatabase
        val values = ContentValues().apply {
            put("dedupe_key", dedupeKey)
            put("sender", sender)
            put("message", message)
            put("source_channel", sourceChannel)
            put("status", "pending")
            put("received_at_ms", receivedAtMs)
            put("retry_count", 0)
        }
        return db.insertWithOnConflict("sync_alerts", null, values, SQLiteDatabase.CONFLICT_IGNORE)
    }

    fun getPendingAlerts(limit: Int = 25): List<QueuedAlert> {
        val db = readableDatabase
        val list = mutableListOf<QueuedAlert>()
        val cursor = db.rawQuery(
            "SELECT id, dedupe_key, sender, message, source_channel, status, kind, bank_name, amount, reference, received_at_ms, retry_count " +
                "FROM sync_alerts WHERE status IN ('pending', 'failed') AND retry_count < 12 ORDER BY id ASC LIMIT ?",
            arrayOf(limit.toString())
        )
        cursor.use {
            while (it.moveToNext()) {
                list.add(
                    QueuedAlert(
                        id = it.getLong(0),
                        dedupeKey = it.getString(1),
                        sender = it.getString(2),
                        message = it.getString(3),
                        sourceChannel = it.getString(4),
                        status = it.getString(5),
                        kind = it.getString(6),
                        bankName = it.getString(7),
                        amount = if (it.isNull(8)) null else it.getDouble(8),
                        reference = it.getString(9),
                        receivedAtMs = it.getLong(10),
                        retryCount = it.getInt(11)
                    )
                )
            }
        }
        return list
    }

    fun markResult(
        id: Long,
        status: String,
        kind: String? = null,
        bankName: String? = null,
        amount: Double? = null,
        reference: String? = null
    ) {
        val db = writableDatabase
        val values = ContentValues().apply {
            put("status", status)
            if (kind != null) put("kind", kind)
            if (bankName != null) put("bank_name", bankName)
            if (amount != null) put("amount", amount)
            if (reference != null) put("reference", reference)
        }
        db.update("sync_alerts", values, "id = ?", arrayOf(id.toString()))
    }

    fun incrementRetry(id: Long) {
        val db = writableDatabase
        db.execSQL(
            "UPDATE sync_alerts SET retry_count = retry_count + 1, status = 'failed' WHERE id = ?",
            arrayOf(id.toString())
        )
    }

    fun getRecentLogs(limit: Int = 100): List<Map<String, Any?>> {
        val db = readableDatabase
        val list = mutableListOf<Map<String, Any?>>()
        val cursor = db.rawQuery(
            "SELECT id, sender, message, source_channel, status, kind, bank_name, amount, reference, received_at_ms " +
                "FROM sync_alerts ORDER BY id DESC LIMIT ?",
            arrayOf(limit.toString())
        )
        cursor.use {
            while (it.moveToNext()) {
                list.add(
                    mapOf(
                        "id" to it.getLong(0),
                        "sender" to it.getString(1),
                        "message" to it.getString(2),
                        "source_channel" to it.getString(3),
                        "status" to it.getString(4),
                        "kind" to it.getString(5),
                        "bank_name" to it.getString(6),
                        "amount" to if (it.isNull(7)) null else it.getDouble(7),
                        "reference" to it.getString(8),
                        "created_at_ms" to it.getLong(9)
                    )
                )
            }
        }
        return list
    }

    fun getCounts(): Triple<Int, Int, Int> {
        val db = readableDatabase
        fun countStatus(where: String): Int {
            db.rawQuery("SELECT COUNT(*) FROM sync_alerts WHERE $where", null).use {
                return if (it.moveToFirst()) it.getInt(0) else 0
            }
        }
        val synced = countStatus("status IN ('synced', 'duplicate')")
        val pending = countStatus("status = 'pending'")
        val failed = countStatus("status = 'failed'")
        return Triple(synced, pending, failed)
    }

    fun clearAll() {
        writableDatabase.delete("sync_alerts", null, null)
    }
}
