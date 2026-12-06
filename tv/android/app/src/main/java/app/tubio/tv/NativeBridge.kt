package app.tubio.tv

import android.app.Activity
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import androidx.sqlite.SQLITE_DATA_BLOB
import androidx.sqlite.SQLITE_DATA_FLOAT
import androidx.sqlite.SQLITE_DATA_INTEGER
import androidx.sqlite.SQLITE_DATA_NULL
import androidx.sqlite.SQLiteConnection
import androidx.sqlite.SQLiteStatement
import androidx.sqlite.driver.bundled.BundledSQLiteDriver
import androidx.sqlite.execSQL
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Synchronous native services for the web app, exposed as `window.TubioNative`.
 * JavaScript calls into a @JavascriptInterface block until they return, which matches the synchronous APIs the
 * desktop code was written against (better-sqlite3, Electron safeStorage).
 *
 * Values cross the bridge as JSON. Blobs are `{"$b64": "…"}`.
 */
class NativeBridge(
    private val activity: Activity,
    databaseFile: File,
    private val onExit: () -> Unit
) {
    private val db: SQLiteConnection = BundledSQLiteDriver().open(databaseFile.absolutePath)
    private val dbLock = Any()

    init {
        // Durable immediately: TVs kill background apps without warning.
        db.execSQL("PRAGMA journal_mode = WAL")
        db.execSQL("PRAGMA synchronous = NORMAL")
        db.execSQL("PRAGMA foreign_keys = ON")
    }

    // ---------------------------------------------------------------- SQLite

    /** Runs one or more statements without parameters (migrations). */
    @JavascriptInterface
    fun sqlExec(sql: String): String = guard {
        synchronized(dbLock) {
            for (statement in splitStatements(sql)) db.execSQL(statement)
        }
        "null"
    }

    /** INSERT/UPDATE/DELETE: returns {changes, lastInsertRowid}. */
    @JavascriptInterface
    fun sqlRun(sql: String, paramsJson: String): String = guard {
        synchronized(dbLock) {
            db.prepare(sql).use { stmt ->
                bindAll(stmt, JSONArray(paramsJson))
                while (stmt.step()) {
                    // Drain any rows (e.g. RETURNING).
                }
            }
            val meta = db.prepare("SELECT changes(), last_insert_rowid()").use { stmt ->
                stmt.step()
                JSONObject().put("changes", stmt.getLong(0)).put("lastInsertRowid", stmt.getLong(1))
            }
            meta.toString()
        }
    }

    /** SELECT: returns an array of row objects. */
    @JavascriptInterface
    fun sqlAll(sql: String, paramsJson: String): String = guard {
        synchronized(dbLock) {
            db.prepare(sql).use { stmt ->
                bindAll(stmt, JSONArray(paramsJson))
                val rows = JSONArray()
                val columns = Array(stmt.getColumnCount()) { stmt.getColumnName(it) }
                while (stmt.step()) {
                    val row = JSONObject()
                    for (i in columns.indices) row.put(columns[i], readColumn(stmt, i))
                    rows.put(row)
                }
                rows.toString()
            }
        }
    }

    private fun bindAll(stmt: SQLiteStatement, params: JSONArray) {
        for (i in 0 until params.length()) {
            val index = i + 1
            when (val value = params.get(i)) {
                JSONObject.NULL -> stmt.bindNull(index)
                is Boolean -> stmt.bindLong(index, if (value) 1 else 0)
                is Int -> stmt.bindLong(index, value.toLong())
                is Long -> stmt.bindLong(index, value)
                is Double -> {
                    if (value % 1.0 == 0.0 && value >= Long.MIN_VALUE && value <= Long.MAX_VALUE) {
                        stmt.bindLong(index, value.toLong())
                    } else {
                        stmt.bindDouble(index, value)
                    }
                }
                is Number -> stmt.bindDouble(index, value.toDouble())
                is String -> stmt.bindText(index, value)
                is JSONObject -> {
                    val b64 = value.optString("\$b64", "")
                    stmt.bindBlob(index, Base64.decode(b64, Base64.NO_WRAP))
                }
                else -> stmt.bindText(index, value.toString())
            }
        }
    }

    private fun readColumn(stmt: SQLiteStatement, i: Int): Any = when (stmt.getColumnType(i)) {
        SQLITE_DATA_NULL -> JSONObject.NULL
        SQLITE_DATA_INTEGER -> stmt.getLong(i)
        SQLITE_DATA_FLOAT -> stmt.getDouble(i)
        SQLITE_DATA_BLOB -> JSONObject().put("\$b64", Base64.encodeToString(stmt.getBlob(i), Base64.NO_WRAP))
        else -> stmt.getText(i)
    }

    /** Splits a migration script on `;` outside quotes and comments. */
    private fun splitStatements(sql: String): List<String> {
        val out = ArrayList<String>()
        val current = StringBuilder()
        var quote: Char? = null
        var i = 0
        while (i < sql.length) {
            val c = sql[i]
            if (quote != null) {
                current.append(c)
                if (c == quote) quote = null
            } else if (c == '\'' || c == '"' || c == '`') {
                quote = c
                current.append(c)
            } else if (c == '-' && i + 1 < sql.length && sql[i + 1] == '-') {
                while (i < sql.length && sql[i] != '\n') i++
                continue
            } else if (c == ';') {
                if (current.isNotBlank()) out.add(current.toString().trim())
                current.setLength(0)
            } else {
                current.append(c)
            }
            i++
        }
        if (current.isNotBlank()) out.add(current.toString().trim())
        return out
    }

    // ---------------------------------------------------- token encryption

    @JavascriptInterface
    fun cipherAvailable(): Boolean = try {
        tokenKey()
        true
    } catch (e: Exception) {
        Log.e(TAG, "Keystore unavailable", e)
        false
    }

    /** AES-GCM with a non-exportable Android Keystore key. Returns base64(iv || ciphertext). */
    @JavascriptInterface
    fun encrypt(plaintext: String): String = guard {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, tokenKey())
        val sealed = cipher.iv + cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        JSONObject.quote(Base64.encodeToString(sealed, Base64.NO_WRAP))
    }

    @JavascriptInterface
    fun decrypt(sealedB64: String): String = guard {
        val sealed = Base64.decode(sealedB64, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, tokenKey(), GCMParameterSpec(128, sealed, 0, GCM_IV_BYTES))
        val plain = cipher.doFinal(sealed, GCM_IV_BYTES, sealed.size - GCM_IV_BYTES)
        JSONObject.quote(String(plain, Charsets.UTF_8))
    }

    private fun tokenKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    // -------------------------------------------------------------- misc

    @JavascriptInterface
    fun sha256Hex(text: String): String =
        MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    @JavascriptInterface
    fun exitApp() {
        activity.runOnUiThread { onExit() }
    }

    @JavascriptInterface
    fun appVersion(): String = BuildConfig.VERSION_NAME

    /** Wraps a call so errors reach JS as {"error": "..."} instead of crashing the bridge thread. */
    private inline fun guard(block: () -> String): String = try {
        block()
    } catch (e: Throwable) {
        Log.e(TAG, "Bridge call failed", e)
        JSONObject().put("__error", e.message ?: e.javaClass.simpleName).toString()
    }

    fun close() {
        synchronized(dbLock) { db.close() }
    }

    companion object {
        private const val TAG = "TubioNative"
        private const val KEY_ALIAS = "tubio_tokens"
        private const val GCM_IV_BYTES = 12
    }
}
