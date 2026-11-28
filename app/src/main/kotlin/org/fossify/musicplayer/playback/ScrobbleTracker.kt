package org.fossify.musicplayer.playback

import android.content.Context
import android.os.Handler
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import org.fossify.musicplayer.extensions.config
import org.fossify.musicplayer.extensions.toTrack
import org.fossify.musicplayer.helpers.ScrobbleStore

/**
 * Registers a "scrobble" for every track that is actually listened to, following the Last.fm
 * rules: the track has to be longer than 30 seconds and has to be played for at least half of
 * its length or 4 minutes, whichever comes first. Only real playing time counts, so seeking
 * or pausing does not help. The timestamp saved is the moment the track started playing,
 * which is what lastfmstats exports as well.
 *
 * All callbacks run on the player's application thread.
 */
class ScrobbleTracker(private val context: Context) : Player.Listener {
    private var handler: Handler? = null
    private var player: Player? = null

    private var mediaId: String? = null
    private var title = ""
    private var artist = ""
    private var album = ""
    private var fallbackDurationMs = 0L

    private var startedAtWallClock = 0L
    private var playedMs = 0L
    private var countingSince = 0L
    private var scrobbled = false

    private val dueRunnable = Runnable { onDue() }

    override fun onEvents(player: Player, events: Player.Events) {
        this.player = player
        if (handler == null) {
            handler = Handler(player.applicationLooper)
        }

        if (events.contains(Player.EVENT_MEDIA_ITEM_TRANSITION) || player.currentMediaItem?.mediaId != mediaId) {
            startNewItem(player.currentMediaItem)
        }

        evaluate(player)
    }

    fun release() {
        handler?.removeCallbacks(dueRunnable)
        handler = null
        player = null
    }

    private fun startNewItem(item: MediaItem?) {
        handler?.removeCallbacks(dueRunnable)
        playedMs = 0L
        countingSince = 0L
        startedAtWallClock = 0L
        scrobbled = false

        mediaId = item?.mediaId
        if (item == null) {
            return
        }

        val metadata = item.mediaMetadata
        val track = item.toTrack()
        title = (metadata.title ?: track?.title).orEmpty().toString()
        artist = (metadata.artist ?: track?.artist).orEmpty().toString().cleanTag()
        album = (metadata.albumTitle ?: track?.album).orEmpty().toString().cleanTag()
        fallbackDurationMs = (track?.duration ?: 0) * 1000L
    }

    /** Starts/stops the stopwatch and (re)schedules the moment the scrobble becomes due. */
    private fun evaluate(player: Player) {
        val handler = handler ?: return
        handler.removeCallbacks(dueRunnable)
        if (mediaId == null || scrobbled || !context.config.scrobblingEnabled) {
            return
        }

        val now = SystemClock.elapsedRealtime()
        if (player.isPlaying) {
            if (countingSince == 0L) {
                countingSince = now
                if (startedAtWallClock == 0L) {
                    startedAtWallClock = System.currentTimeMillis()
                }
            }

            val threshold = getThresholdMs(player)
            if (threshold > 0) {
                val remaining = threshold - (playedMs + now - countingSince)
                handler.postDelayed(dueRunnable, remaining.coerceAtLeast(0L))
            }
        } else if (countingSince != 0L) {
            playedMs += now - countingSince
            countingSince = 0L
        }
    }

    /** 0 means "not eligible (yet)": unknown duration or a track shorter than 30 seconds. */
    private fun getThresholdMs(player: Player): Long {
        val duration = player.duration.takeIf { it != C.TIME_UNSET && it > 0 } ?: fallbackDurationMs
        if (duration <= MIN_TRACK_LENGTH_MS) {
            return 0L
        }

        return minOf(duration / 2, MAX_THRESHOLD_MS)
    }

    private fun onDue() {
        val player = player ?: return
        if (scrobbled || countingSince == 0L || !player.isPlaying) {
            return
        }

        val threshold = getThresholdMs(player)
        val played = playedMs + SystemClock.elapsedRealtime() - countingSince
        if (threshold <= 0L || played < threshold - TOLERANCE_MS) {
            evaluate(player)
            return
        }

        scrobbled = true
        if (title.isBlank() || !context.config.scrobblingEnabled) {
            return
        }

        ScrobbleStore.getInstance(context).appendAsync(
            ScrobbleStore.Scrobble(
                track = title,
                artist = artist,
                album = album,
                albumId = "",
                date = startedAtWallClock.takeIf { it > 0 } ?: System.currentTimeMillis()
            )
        )
    }

    private fun String.cleanTag() = if (this == "<unknown>") "" else this

    private companion object {
        const val MIN_TRACK_LENGTH_MS = 30_000L
        const val MAX_THRESHOLD_MS = 4 * 60_000L
        const val TOLERANCE_MS = 750L
    }
}
