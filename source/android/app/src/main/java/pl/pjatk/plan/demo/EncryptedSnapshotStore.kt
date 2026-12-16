package pl.pjatk.plan.demo

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.KeyStore
import java.time.Instant
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class EncryptedSnapshotStore(context: Context, private val fileName: String = "account-v1.bin",
    private val alias: String = "pjatk.snapshot.v1") : SnapshotStore {
    init { require(Regex("[A-Za-z0-9._-]+").matches(fileName)) }
    private val file = AtomicFile(File(context.noBackupFilesDir, fileName))
    private fun key(): SecretKey {
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keys.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build())
        }.generateKey()
    }
    @Synchronized override fun read(): AccountSnapshot = readPayload()?.let { json ->
        decode(json).copy(hasRememberedPassword = rememberedPassword(json) != null)
    } ?: AccountSnapshot()

    @Synchronized override fun readRememberedPassword(username: String): String? {
        val json = readPayload() ?: return null
        // Authenticate the owner without constructing every CalendarEvent a second time.
        require(json.getInt("schema") == 1)
        return if (!json.getBoolean("logoutPending") && !json.isNull("username") &&
            json.getString("username").equals(username, true)) rememberedPassword(json) else null
    }
    private fun rememberedPassword(json: JSONObject): String? {
        if (!json.has("rememberedPassword") || json.isNull("rememberedPassword")) return null
        val password = json.getString("rememberedPassword")
        require(password.isNotEmpty() && password.length <= 8192)
        require(!json.isNull("username") && !json.getBoolean("logoutPending"))
        return password
    }
    private fun readPayload(): JSONObject? {
        if (!file.baseFile.exists() && !File(file.baseFile.path + ".bak").exists()) return null
        try {
            val encoded = file.openRead().use {
                // Bound allocation while reading, including a file which grows during the read.
                require(it.channel.size() <= MAX_ENCODED_BYTES)
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                var total = 0
                while (true) {
                    val count = it.read(buffer)
                    if (count < 0) break
                    total += count
                    require(total <= MAX_ENCODED_BYTES)
                    output.write(buffer, 0, count)
                }
                require(total >= HEADER_BYTES + TAG_BYTES)
                output.toByteArray()
            }
            require(encoded[0].toInt() == 1)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, encoded.copyOfRange(1, 13)))
            cipher.updateAAD(alias.toByteArray(Charsets.UTF_8))
            val plaintext = cipher.doFinal(encoded.copyOfRange(HEADER_BYTES, encoded.size))
            return try { JSONObject(String(plaintext, Charsets.UTF_8)) } finally { plaintext.fill(0) }
        } catch (_: Exception) {
            // Do not silently overwrite an unreadable snapshot or pretend logout succeeded.
            throw PlanException("Nie można odczytać zaszyfrowanego zapisu. Dane zachowano. Spróbuj ponownie; reset pamięci aplikacji usuwa je bez potwierdzenia wylogowania serwera.")
        }
    }
    @Synchronized override fun write(snapshot: AccountSnapshot) {
        val retained = if (snapshot.hasRememberedPassword) {
            val owner = snapshot.username ?: throw PlanException("Brak konta dla zapamiętanego hasła.")
            readRememberedPassword(owner) ?: throw PlanException("Nie można odczytać zapamiętanego hasła. Zaloguj się ponownie.")
        } else null
        writeWithPassword(snapshot, retained)
    }
    @Synchronized override fun writeWithPassword(snapshot: AccountSnapshot, password: String?) {
        require(snapshot.hasRememberedPassword == (password != null))
        require(password == null || snapshot.username != null && !snapshot.logoutPending && password.isNotEmpty() && password.length <= 8192)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(alias.toByteArray(Charsets.UTF_8))
        require(cipher.iv.size == 12)
        val payload = encode(snapshot).put("rememberedPassword", password ?: JSONObject.NULL)
        val plaintext = payload.toString().toByteArray(Charsets.UTF_8)
        val encrypted = try {
            require(plaintext.size <= MAX_ENCODED_BYTES - HEADER_BYTES - TAG_BYTES)
            cipher.doFinal(plaintext)
        } finally { plaintext.fill(0) }
        require(HEADER_BYTES + encrypted.size <= MAX_ENCODED_BYTES)
        val output = file.startWrite()
        try {
            output.write(byteArrayOf(1)); output.write(cipher.iv); output.write(encrypted)
            file.finishWrite(output)
        } catch (failure: Exception) { file.failWrite(output); throw failure }
    }
    private fun encode(s: AccountSnapshot) = JSONObject().apply {
        put("schema", 1); put("username", s.username ?: JSONObject.NULL)
        put("syncedAt", s.syncedAt?.toString() ?: JSONObject.NULL)
        put("needsLogin", s.needsLogin); put("logoutPending", s.logoutPending)
        put("logoutDeadline", s.logoutDeadline?.toString() ?: JSONObject.NULL)
        put("cookies", JSONArray(s.cookies))
        put("lecturerByCode", JSONObject(s.lecturerByCode))
        s.lecturerVerification?.let { verification ->
            put("lecturerVerification", JSONObject().apply {
                put("completedAt", verification.completedAt?.toString() ?: JSONObject.NULL)
                put("pendingCodes", JSONArray(verification.pendingCodes))
            })
        }
        put("events", JSONArray().apply { s.events.forEach { e -> put(JSONObject().apply {
            put("id", e.id); put("start", e.start.toString()); put("end", e.end.toString())
            put("subject", e.subject); put("type", e.type); put("room", e.room)
            put("subjectCode", e.subjectCode)
            put("lecturer", e.lecturer.takeUnless { it == s.lecturerByCode[e.subjectCode] }.orEmpty())
            put("group", e.group)
            e.lecturerFetchedAt?.let { put("lecturerFetchedAt", it.toString()) }
            e.lecturerFailedAt?.let { put("lecturerFailedAt", it.toString()) }
        }) } })
    }
    private fun decode(json: JSONObject): AccountSnapshot {
        require(json.getInt("schema") == 1)
        fun optional(key: String) = if (json.isNull(key)) null else json.getString(key)
        val events = json.getJSONArray("events")
        require(events.length() <= 10000)
        var segments = 0
        val parsed = (0 until events.length()).map { index ->
            val event = events.getJSONObject(index)
            CalendarEvent(event.getString("id"), Instant.parse(event.getString("start")),
                Instant.parse(event.getString("end")), event.getString("subject"),
                event.getString("type"), event.getString("room"), event.getString("lecturer"), event.getString("group"),
                event.optString("subjectCode", ""),
                event.optString("lecturerFetchedAt", "").takeIf { it.isNotBlank() && it != "null" }?.let(Instant::parse),
                event.optString("lecturerFailedAt", "").takeIf { it.isNotBlank() && it != "null" }?.let(Instant::parse))
                .also {
                    require(it.end > it.start && java.time.Duration.between(it.start, it.end) <= java.time.Duration.ofDays(31))
                    segments += it.lessonDayCount()
                    require(segments <= MAX_PLAN_LESSONS)
                }
        }
        require(parsed.map { it.id }.distinct().size == parsed.size)
        val cookies = json.getJSONArray("cookies"); require(cookies.length() <= 64)
        val names = if (json.isNull("lecturerByCode")) emptyMap() else json.getJSONObject("lecturerByCode").let { map ->
            map.keys().asSequence().associateWith { code ->
                require(isSubjectCode(code))
                map.getString(code).also { require(it.isNotBlank() && it.length <= 8192) }
            }
        }
        val verification = if (json.isNull("lecturerVerification")) null else json.getJSONObject("lecturerVerification").let { record ->
            val pending = record.getJSONArray("pendingCodes")
            require(pending.length() <= 10000)
            val codes = (0 until pending.length()).mapTo(mutableSetOf()) { index ->
                pending.getString(index).also { require(isSubjectCode(it)) }
            }
            LecturerVerification(if (record.isNull("completedAt")) null else Instant.parse(record.getString("completedAt")), codes)
        }
        val snapshot = AccountSnapshot(optional("username"), parsed.withLecturers(names),
            (0 until cookies.length()).map { cookies.getString(it).also { c -> require(c.length <= 8192) } },
            optional("syncedAt")?.let(Instant::parse), json.getBoolean("needsLogin"),
            json.getBoolean("logoutPending"), optional("logoutDeadline")?.let(Instant::parse),
            lecturerByCode = names, lecturerVerification = verification)
        require(!snapshot.logoutPending || snapshot.username == null)
        require(snapshot.username != null || snapshot.events.isEmpty() && names.isEmpty() && verification == null)
        return snapshot
    }
    private companion object {
        const val MAX_ENCODED_BYTES = 12 * 1024 * 1024
        const val HEADER_BYTES = 13 // version + 96-bit IV; the GCM tag is part of ciphertext
        const val TAG_BYTES = 16
    }
}
