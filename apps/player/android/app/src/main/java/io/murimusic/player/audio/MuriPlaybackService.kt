package io.murimusic.player.audio

import android.content.Intent
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * Foreground media service: keeps playback alive in the background and publishes the media session used
 * by the notification, the lock screen and Bluetooth/headset buttons. The session wraps the player in a
 * [ForwardingPlayer] so every transport command goes through [PlayerController] (the queue authority).
 */
class MuriPlaybackService : MediaSessionService() {
    private var session: MediaSession? = null

    override fun onCreate() {
        super.onCreate()
        val exo = ExoPlayer.Builder(this)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build(),
                /* handleAudioFocus = */ true,
            )
            .setHandleAudioBecomingNoisy(true) // pauses when headphones or a Bluetooth sink disconnect
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        val controller = PlayerController(exo)
        AudioRuntime.controller = controller
        session = MediaSession.Builder(this, RoutedPlayer(exo, controller)).build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    /** Swiping the app away while paused stops the service; while playing it keeps going. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = session?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) stopSelf()
    }

    override fun onDestroy() {
        AudioRuntime.controller?.release()
        AudioRuntime.controller = null
        session?.release()
        session = null
        super.onDestroy()
    }
}

/** Sends transport commands from the notification/Bluetooth to the queue instead of ExoPlayer's own list. */
private class RoutedPlayer(player: Player, private val controller: PlayerController) : ForwardingPlayer(player) {
    override fun getAvailableCommands(): Player.Commands =
        super.getAvailableCommands().buildUpon()
            .add(Player.COMMAND_SEEK_TO_NEXT)
            .add(Player.COMMAND_SEEK_TO_PREVIOUS)
            .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
            .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
            .build()

    override fun isCommandAvailable(command: Int): Boolean = availableCommands.contains(command)
    override fun play() { controller.play() }
    override fun pause() { controller.pause() }
    override fun seekToNext() { controller.next() }
    override fun seekToPrevious() { controller.previous() }
    override fun seekToNextMediaItem() { controller.next() }
    override fun seekToPreviousMediaItem() { controller.previous() }
    override fun seekTo(positionMs: Long) { controller.seek(positionMs) }
    override fun hasNextMediaItem(): Boolean = true
    override fun hasPreviousMediaItem(): Boolean = true
}
