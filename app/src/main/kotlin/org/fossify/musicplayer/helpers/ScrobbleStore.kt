package org.fossify.musicplayer.helpers

import android.content.Context
import android.util.JsonReader
import android.util.JsonToken
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.io.RandomAccessFile
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

/**
 * Local "scrobble" history, stored as a JSON file that has exactly the same schema as the
 * lastfmstats export read by MineFM:
 *
 * ```
 * { "username": "...", "scrobbles": [ { "track", "artist", "album", "albumId", "date" (epoch ms) } ] }
 * ```
 *
 * The file can therefore be exported and opened by MineFM as is (and the other way around: an
 * export from lastfmstats can be imported and merged here).
 */
class ScrobbleStore private constructor(context: Context) {

    data class Scrobble(
        val track: String,
        val artist: String,
        val album: String,
        val albumId: String,
        val date: Long,
    ) {
        fun key() = "$artist\u0001$track\u0001$date"
    }

    data class ImportResult(val added: Int, val total: Int)

    private val file = File(context.applicationContext.filesDir, FILE_NAME)
    private val lock = Any()
    private val writer = Executors.newSingleThreadExecutor()
    private val versionCounter = AtomicLong(0)

    /** Changes every time the file is modified; lets the UI know when it has to reload. */
    val version: Long get() = versionCounter.get()

    fun appendAsync(scrobble: Scrobble) {
        writer.execute {
            try {
                append(scrobble)
            } catch (ignored: Exception) {
            }
        }
    }

    /** Appends one entry keeping the file a valid JSON document at all times. */
    fun append(scrobble: Scrobble) = synchronized(lock) {
        ensureFile()
        val footer = FOOTER.toByteArray(Charsets.UTF_8)
        var appended = false
        RandomAccessFile(file, "rw").use { raf ->
            val footerStart = raf.length() - footer.size
            if (footerStart > 0) {
                val tail = ByteArray(footer.size)
                raf.seek(footerStart)
                raf.readFully(tail)
                if (tail.contentEquals(footer)) {
                    raf.seek(footerStart - 1)
                    val isEmpty = raf.read().toChar() == '['
                    val chunk = (if (isEmpty) "" else ",") + "\n" + scrobble.toJson() + FOOTER
                    raf.seek(footerStart)
                    raf.write(chunk.toByteArray(Charsets.UTF_8))
                    appended = true
                }
            }
        }

        if (!appended) {
            // unexpected layout (edited by hand?): rebuild the file in the canonical format
            writeAll(readUsername(), readAll() + scrobble)
        }
        versionCounter.incrementAndGet()
    }

    /** Merges a lastfmstats/MineFM JSON (or a bare array of scrobbles) into the local history. */
    fun importFrom(input: InputStream): ImportResult = synchronized(lock) {
        val incoming = readScrobbles(input)
        val incomingUser = incoming.first
        val current = readAll()
        val seen = HashSet<String>(current.size * 2)
        current.forEach { seen.add(it.key()) }

        val merged = ArrayList<Scrobble>(current)
        var added = 0
        for (s in incoming.second) {
            if (seen.add(s.key())) {
                merged.add(s)
                added++
            }
        }

        merged.sortBy { it.date }
        val currentUser = readUsername()
        val user = if (currentUser == DEFAULT_USERNAME && !incomingUser.isNullOrBlank()) incomingUser else currentUser
        writeAll(user, merged)
        versionCounter.incrementAndGet()
        ImportResult(added, merged.size)
    }

    fun exportTo(output: OutputStream) = synchronized(lock) {
        ensureFile()
        file.inputStream().use { it.copyTo(output) }
    }

    /** Raw file content, served to the stats WebView. */
    fun readBytes(): ByteArray = synchronized(lock) {
        ensureFile()
        file.readBytes()
    }

    /** `lastfmstats-<user>.json`: the same name pattern MineFM looks for. */
    fun exportFileName(): String {
        val user = synchronized(lock) { ensureFile(); readUsername() }
        return "lastfmstats-${user.replace(Regex("[^\\p{L}\\p{N}._-]"), "_")}.json"
    }

    // ---------------------------------------------------------------------------------------

    private fun ensureFile() {
        if (!file.exists() || file.length() == 0L) {
            writeAll(DEFAULT_USERNAME, emptyList())
        }
    }

    private fun readUsername(): String {
        if (!file.exists()) return DEFAULT_USERNAME
        return try {
            file.inputStream().use { readScrobbles(it, onlyUser = true).first } ?: DEFAULT_USERNAME
        } catch (e: Exception) {
            DEFAULT_USERNAME
        }
    }

    private fun readAll(): List<Scrobble> {
        if (!file.exists()) return emptyList()
        return try {
            file.inputStream().use { readScrobbles(it).second }
        } catch (e: Exception) {
            emptyList()
        }
    }

    /** Atomic rewrite (temp file + rename). */
    private fun writeAll(username: String, scrobbles: List<Scrobble>) {
        val tmp = File(file.parentFile, "$FILE_NAME.tmp")
        tmp.bufferedWriter(Charsets.UTF_8).use { out ->
            out.write("{\n  \"username\": ${JSONObject.quote(username)},\n  \"scrobbles\": [")
            scrobbles.forEachIndexed { i, s ->
                out.write(if (i == 0) "\n" else ",\n")
                out.write(s.toJson())
            }
            out.write(FOOTER)
        }
        if (!tmp.renameTo(file)) {
            tmp.copyTo(file, overwrite = true)
            tmp.delete()
        }
    }

    private fun Scrobble.toJson() = buildString {
        append("    {\n")
        append("      \"track\": ").append(JSONObject.quote(track)).append(",\n")
        append("      \"artist\": ").append(JSONObject.quote(artist)).append(",\n")
        append("      \"album\": ").append(JSONObject.quote(album)).append(",\n")
        append("      \"albumId\": ").append(JSONObject.quote(albumId)).append(",\n")
        append("      \"date\": ").append(date).append("\n")
        append("    }")
    }

    /** Returns (username, scrobbles). Accepts `{username, scrobbles}` or a bare array. */
    private fun readScrobbles(input: InputStream, onlyUser: Boolean = false): Pair<String?, List<Scrobble>> {
        var username: String? = null
        val list = ArrayList<Scrobble>()
        JsonReader(InputStreamReader(input, Charsets.UTF_8)).use { reader ->
            when (reader.peek()) {
                JsonToken.BEGIN_ARRAY -> readArray(reader, list)
                JsonToken.BEGIN_OBJECT -> {
                    reader.beginObject()
                    while (reader.hasNext()) {
                        when (reader.nextName()) {
                            "username" -> {
                                username = if (reader.peek() == JsonToken.STRING) reader.nextString() else {
                                    reader.skipValue(); null
                                }
                                if (onlyUser) return Pair(username, list)
                            }

                            "scrobbles" -> if (reader.peek() == JsonToken.BEGIN_ARRAY) readArray(reader, list) else reader.skipValue()
                            else -> reader.skipValue()
                        }
                    }
                    reader.endObject()
                }

                else -> throw IllegalArgumentException("Invalid scrobbles file")
            }
        }
        return Pair(username, list)
    }

    private fun readArray(reader: JsonReader, out: MutableList<Scrobble>) {
        reader.beginArray()
        while (reader.hasNext()) {
            if (reader.peek() != JsonToken.BEGIN_OBJECT) {
                reader.skipValue()
                continue
            }

            var track = ""
            var artist = ""
            var album = ""
            var albumId = ""
            var date = 0L
            reader.beginObject()
            while (reader.hasNext()) {
                val name = reader.nextName()
                val token = reader.peek()
                if (token == JsonToken.NULL) {
                    reader.skipValue()
                    continue
                }

                when (name) {
                    "track" -> track = reader.nextStringSafe()
                    "artist" -> artist = reader.nextStringSafe()
                    "album" -> album = reader.nextStringSafe()
                    "albumId" -> albumId = reader.nextStringSafe()
                    "date" -> date = reader.nextStringSafe().toDoubleOrNull()?.toLong() ?: 0L
                    else -> reader.skipValue()
                }
            }
            reader.endObject()

            if (track.isNotBlank() && date > 0) {
                out.add(Scrobble(track, artist, album, albumId, date))
            }
        }
        reader.endArray()
    }

    private fun JsonReader.nextStringSafe(): String = when (peek()) {
        JsonToken.STRING, JsonToken.NUMBER -> nextString()
        else -> {
            skipValue(); ""
        }
    }

    companion object {
        const val FILE_NAME = "scrobbles.json"
        const val DEFAULT_USERNAME = "ouvinte"
        private const val FOOTER = "\n  ]\n}\n"

        @Volatile
        private var instance: ScrobbleStore? = null

        fun getInstance(context: Context): ScrobbleStore {
            return instance ?: synchronized(this) {
                instance ?: ScrobbleStore(context).also { instance = it }
            }
        }
    }
}
