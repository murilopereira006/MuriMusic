package io.murimusic.player.audio

import android.content.Intent
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject

/**
 * Capacitor bridge for the native engine. Mirrors the desktop commands one to one (`load`, `play`, ...)
 * and pushes the state through the `state` event; see packages/audio/src/native-engine.ts for the JS side.
 */
@CapacitorPlugin(name = "MuriAudio")
class MuriAudioPlugin : Plugin() {
    private var unsubscribe: (() -> Unit)? = null

    override fun load() {
        ensureService()
    }

    private fun ensureService() {
        ContextCompat.startForegroundService(context, Intent(context, MuriPlaybackService::class.java))
    }

    /** Runs [block] on the main thread once the service has created the controller. */
    private fun withController(call: PluginCall, block: (PlayerController) -> PlaybackSnapshot) {
        ensureService()
        activity.runOnUiThread {
            val controller = AudioRuntime.controller
            if (controller == null) {
                call.reject("audio engine not ready")
                return@runOnUiThread
            }
            attach(controller)
            try {
                call.resolve(StateJson.toJson(block(controller)))
            } catch (e: InvalidQueueInput) {
                call.reject("invalid input: ${e.field}")
            } catch (e: EntryNotFound) {
                call.reject("entry not found")
            }
        }
    }

    private fun attach(controller: PlayerController) {
        if (unsubscribe != null) return
        unsubscribe = controller.addListener { notifyListeners("state", StateJson.toJson(it)) }
    }

    @PluginMethod
    fun load(call: PluginCall) {
        val entries = StateJson.entries(call.getArray("entries"))
        val start = call.getString("startEntryId") ?: return call.reject("startEntryId required")
        val position = call.getLong("positionMs", 0L) ?: 0L
        withController(call) { it.load(entries, start, position, StateJson.sources(call.getObject("sources"))) }
    }

    @PluginMethod
    fun replaceQueue(call: PluginCall) {
        val entries = StateJson.entries(call.getArray("entries"))
        val current = call.getString("currentEntryId") ?: return call.reject("currentEntryId required")
        withController(call) { it.replaceQueue(entries, current, StateJson.sources(call.getObject("sources"))) }
    }

    @PluginMethod
    fun addToEnd(call: PluginCall) {
        val entries = StateJson.entries(call.getArray("entries"))
        withController(call) { it.addToEnd(entries, StateJson.sources(call.getObject("sources"))) }
    }

    @PluginMethod
    fun playNext(call: PluginCall) {
        val entries = StateJson.entries(call.getArray("entries"))
        withController(call) { it.playNext(entries, StateJson.sources(call.getObject("sources"))) }
    }

    @PluginMethod fun play(call: PluginCall) = withController(call) { it.play() }
    @PluginMethod fun pause(call: PluginCall) = withController(call) { it.pause() }
    @PluginMethod fun stop(call: PluginCall) = withController(call) { it.stop() }
    @PluginMethod fun next(call: PluginCall) = withController(call) { it.next() }
    @PluginMethod fun previous(call: PluginCall) = withController(call) { it.previous() }
    @PluginMethod fun clear(call: PluginCall) = withController(call) { it.clear() }

    @PluginMethod
    fun seek(call: PluginCall) {
        val position = call.getLong("positionMs") ?: return call.reject("positionMs required")
        withController(call) { it.seek(position) }
    }

    @PluginMethod
    fun setShuffle(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: return call.reject("enabled required")
        withController(call) { it.setShuffle(enabled) }
    }

    @PluginMethod
    fun setRepeat(call: PluginCall) {
        val mode = StateJson.repeat(call.getString("mode")) ?: return call.reject("invalid repeat mode")
        withController(call) { it.setRepeat(mode) }
    }

    @PluginMethod
    fun moveEntry(call: PluginCall) {
        val id = call.getString("entryId") ?: return call.reject("entryId required")
        val to = call.getInt("toIndex") ?: return call.reject("toIndex required")
        withController(call) { it.moveEntry(id, to) }
    }

    @PluginMethod
    fun removeEntry(call: PluginCall) {
        val id = call.getString("entryId") ?: return call.reject("entryId required")
        withController(call) { it.removeEntry(id) }
    }

    @PluginMethod
    fun getState(call: PluginCall) {
        withController(call) { it.snapshot() }
    }

    override fun handleOnDestroy() {
        unsubscribe?.invoke()
        unsubscribe = null
        super.handleOnDestroy()
    }
}

/** JSON <-> model mapping, kept free of Android classes except org.json so it can be unit-tested. */
object StateJson {
    fun entries(array: JSArray?): List<QueueEntry> {
        val raw: JSONArray = array ?: return emptyList()
        return (0 until raw.length()).map { i ->
            val item = raw.getJSONObject(i)
            val track = item.getJSONObject("track")
            QueueEntry(
                entryId = item.getString("entryId"),
                durationMs = if (track.has("durationMs") && !track.isNull("durationMs")) track.getLong("durationMs") else null,
                track = track,
            )
        }
    }

    fun sources(obj: JSObject?): Map<String, String> {
        val raw: JSONObject = obj ?: return emptyMap()
        return raw.keys().asSequence().associateWith { raw.getString(it) }
    }

    fun repeat(value: String?): Repeat? = when (value) {
        "off" -> Repeat.OFF
        "queue" -> Repeat.QUEUE
        "track" -> Repeat.TRACK
        else -> null
    }

    fun toJson(state: PlaybackSnapshot): JSObject = JSObject().apply {
        put(
            "queue",
            JSONArray().also { array ->
                for (entry in state.queue) {
                    array.put(JSONObject().put("entryId", entry.entryId).put("track", entry.track))
                }
            },
        )
        put("currentEntryId", state.currentEntryId ?: JSONObject.NULL)
        put("positionMs", state.positionMs)
        put("durationMs", state.durationMs ?: JSONObject.NULL)
        put("status", state.status.name.lowercase())
        put("shuffle", state.shuffle)
        put("repeat", state.repeat.name.lowercase())
        put("revision", state.revision)
    }
}
