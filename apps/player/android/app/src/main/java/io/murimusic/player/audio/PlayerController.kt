package io.murimusic.player.audio

import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer

/**
 * Couples [PlaybackQueue] to one Media3 [ExoPlayer]. The queue is the authority: after every command the
 * difference between the queue state and what the player holds is turned into player calls, so ExoPlayer
 * only ever plays a single item and never owns a playlist of its own. All calls must happen on the main
 * thread (Media3's application looper).
 */
class PlayerController(
    private val player: ExoPlayer,
    private val queue: PlaybackQueue = PlaybackQueue(System.nanoTime().toInt()),
) : Player.Listener {
    private val sources = HashMap<String, String>()
    private val listeners = LinkedHashSet<(PlaybackSnapshot) -> Unit>()
    private val handler = Handler(Looper.getMainLooper())
    private var loaded: String? = null
    private var lastPublished = -1L

    private val ticker = object : Runnable {
        override fun run() {
            if (player.isPlaying) {
                queue.reportPosition(player.currentPosition)
                publish()
            }
            handler.postDelayed(this, POSITION_INTERVAL_MS)
        }
    }

    init {
        player.addListener(this)
        handler.postDelayed(ticker, POSITION_INTERVAL_MS)
    }

    fun snapshot(): PlaybackSnapshot = queue.snapshot()

    fun addListener(listener: (PlaybackSnapshot) -> Unit): () -> Unit {
        listeners.add(listener)
        return { listeners.remove(listener) }
    }

    fun release() {
        handler.removeCallbacks(ticker)
        player.removeListener(this)
        player.release()
        listeners.clear()
    }

    // ---- commands -----------------------------------------------------------------------------

    fun load(entries: List<QueueEntry>, startEntryId: String, positionMs: Long, newSources: Map<String, String>) =
        command { sources.putAll(newSources); queue.load(entries, startEntryId, positionMs) }

    fun replaceQueue(entries: List<QueueEntry>, currentEntryId: String, newSources: Map<String, String>) =
        command { sources.putAll(newSources); queue.replaceQueue(entries, currentEntryId) }

    fun addToEnd(entries: List<QueueEntry>, newSources: Map<String, String>) =
        command { sources.putAll(newSources); queue.addToEnd(entries) }

    fun playNext(entries: List<QueueEntry>, newSources: Map<String, String>) =
        command { sources.putAll(newSources); queue.playNext(entries) }

    fun play() = command { queue.play() }
    fun pause() = command { queue.pause() }
    fun stop() = command { queue.stop() }
    fun seek(positionMs: Long) = command { queue.seek(positionMs) }
    fun next() = command { queue.next() }
    fun previous() = command { queue.previous() }
    fun setShuffle(enabled: Boolean) = command { queue.setShuffle(enabled) }
    fun setRepeat(mode: Repeat) = command { queue.setRepeat(mode) }
    fun moveEntry(entryId: String, toIndex: Int) = command { queue.moveEntry(entryId, toIndex) }
    fun removeEntry(entryId: String) = command { queue.remove(entryId) }
    fun clear() = command { queue.clear() }

    private fun command(change: () -> Unit): PlaybackSnapshot {
        val before = queue.snapshot()
        change()
        syncPlayer(before)
        publish()
        return queue.snapshot()
    }

    /** Turns the change between two queue states into player calls. */
    private fun syncPlayer(before: PlaybackSnapshot) {
        val now = queue.snapshot()
        val current = now.currentEntryId
        if (current == null) {
            if (loaded != null) player.stop().also { player.clearMediaItems() }
            loaded = null
            return
        }
        val wantsPlay = now.status == Status.PLAYING || now.status == Status.BUFFERING || now.status == Status.LOADING
        val entryChanged = loaded != current || before.currentEntryId != current
        if (entryChanged || (before.status == Status.ENDED && wantsPlay)) {
            val source = sources[current]
            if (source == null) {
                // No way to play this entry: surface the error instead of pretending to play.
                loaded = null
                queue.reportError()
                return
            }
            player.setMediaItem(MediaItem.fromUri(source), now.positionMs)
            player.prepare()
            player.playWhenReady = wantsPlay
            loaded = current
            return
        }
        if (now.positionMs != before.positionMs) player.seekTo(now.positionMs)
        if (before.status != now.status) {
            when (now.status) {
                Status.PLAYING, Status.BUFFERING, Status.LOADING -> player.playWhenReady = true
                Status.PAUSED -> player.playWhenReady = false
                Status.IDLE, Status.ENDED, Status.ERROR -> player.stop()
            }
        }
    }

    private fun publish() {
        val state = queue.snapshot()
        if (state.revision == lastPublished) return
        lastPublished = state.revision
        for (listener in listeners.toList()) listener(state)
    }

    // ---- feedback from ExoPlayer ----------------------------------------------------------------

    override fun onPlaybackStateChanged(playbackState: Int) {
        when (playbackState) {
            Player.STATE_BUFFERING -> queue.setBuffering(true)
            Player.STATE_READY -> {
                if (player.duration > 0) queue.reportDuration(player.duration)
                queue.setBuffering(false)
            }
            Player.STATE_ENDED -> {
                val before = queue.snapshot()
                queue.trackEnded()
                syncPlayer(before)
            }
            else -> Unit
        }
        publish()
    }

    /**
     * Audio focus loss, a phone call or a Bluetooth disconnect clear playWhenReady inside ExoPlayer;
     * mirror that into the queue so the UI shows "paused". Resuming is always an explicit command.
     */
    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        val status = queue.snapshot().status
        if (!playWhenReady && (status == Status.PLAYING || status == Status.BUFFERING)) queue.pause()
        publish()
    }

    override fun onPlayerError(error: PlaybackException) {
        loaded = null
        queue.reportError()
        publish()
    }

    private companion object {
        const val POSITION_INTERVAL_MS = 500L
    }
}
