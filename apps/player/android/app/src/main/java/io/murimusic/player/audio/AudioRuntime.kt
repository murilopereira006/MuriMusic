package io.murimusic.player.audio

/** Process-wide handle to the controller owned by [MuriPlaybackService]; null until the service runs. */
object AudioRuntime {
    @Volatile
    var controller: PlayerController? = null
}
