package io.murimusic.player.audio

/** One queue slot. [track] is the opaque JSON object from JS, handed back unchanged in state events. */
data class QueueEntry(val entryId: String, val durationMs: Long?, val track: Any? = null)

enum class Status { IDLE, LOADING, PLAYING, PAUSED, BUFFERING, ENDED, ERROR }

enum class Repeat { OFF, QUEUE, TRACK }

data class PlaybackSnapshot(
    val queue: List<QueueEntry>,
    val currentEntryId: String?,
    val positionMs: Long,
    val durationMs: Long?,
    val status: Status,
    val shuffle: Boolean,
    val repeat: Repeat,
    val revision: Long,
)

class InvalidQueueInput(val field: String) : IllegalArgumentException(field)

class EntryNotFound(val entryId: String) : NoSuchElementException(entryId)

/** mulberry32, bit-identical to packages/audio/src/rng.ts, so shuffle orders match the TypeScript model. */
class Rng(seed: Int) {
    private var state = seed

    fun nextDouble(): Double {
        state += 0x6D2B79F5
        var t = state
        t = (t xor (t ushr 15)) * (t or 1)
        t = t xor (t + (t xor (t ushr 7)) * (t or 61))
        val result = (t xor (t ushr 14)).toLong() and 0xFFFFFFFFL
        return result / 4294967296.0
    }

    fun below(n: Int): Int = minOf((nextDouble() * n).toInt(), maxOf(n - 1, 0))
}

/**
 * Playback queue and state machine. A Kotlin port of PlaybackMachine (packages/audio) and of the Rust
 * `queue.rs`; the TypeScript model defines the semantics. Pure Kotlin on purpose: no Android types, so
 * it runs under plain JUnit. The Media3 glue lives in [PlayerController].
 */
class PlaybackQueue(seed: Int = 1) {
    companion object {
        const val RESTART_THRESHOLD_MS = 3000L
    }

    private val rng = Rng(seed)
    private var queue: List<QueueEntry> = emptyList()
    private var order: List<String> = emptyList()
    private var current: String? = null
    private var positionMs = 0L
    private var durationMs: Long? = null
    private var status = Status.IDLE
    private var shuffle = false
    private var repeat = Repeat.OFF
    private var revision = 0L

    fun snapshot() = PlaybackSnapshot(queue, current, positionMs, durationMs, status, shuffle, repeat, revision)

    fun currentEntry(): QueueEntry? = queue.firstOrNull { it.entryId == current }

    // ---- commands -----------------------------------------------------------------------------

    /** Loads a queue paused at [position]. There is never an autoplay after a restore. */
    fun load(entries: List<QueueEntry>, startEntryId: String, position: Long) {
        requireUnique(entries, "entries")
        if (entries.none { it.entryId == startEntryId }) throw InvalidQueueInput("startEntryId")
        queue = entries
        current = startEntryId
        rebuildOrder()
        durationMs = currentDuration()
        positionMs = clamp(position)
        status = Status.PAUSED
        commit()
    }

    fun play() {
        val id = current ?: return
        if (status == Status.ENDED) {
            goTo(order.firstOrNull() ?: id, Status.PLAYING)
            return
        }
        if (isActive(status)) return
        status = Status.PLAYING
        commit()
    }

    fun pause() {
        if (!isActive(status)) return
        status = Status.PAUSED
        commit()
    }

    fun stop() {
        if (current == null) return
        positionMs = 0
        status = Status.PAUSED
        commit()
    }

    fun seek(position: Long) {
        if (current == null) return
        val next = clamp(position)
        if (next == positionMs) return
        positionMs = next
        commit()
    }

    fun next() {
        if (current != null) advance(manual = true)
    }

    fun previous() {
        val id = current ?: return
        if (positionMs > RESTART_THRESHOLD_MS) {
            seek(0)
            return
        }
        val index = currentOrderIndex()
        val before = if (index != null && index > 0) order[index - 1] else null
        when {
            before != null -> goTo(before, resumeStatus())
            repeat == Repeat.QUEUE -> goTo(order.lastOrNull() ?: id, resumeStatus())
            else -> seek(0)
        }
    }

    fun setShuffle(enabled: Boolean) {
        if (enabled == shuffle) return
        shuffle = enabled
        rebuildOrder()
        commit()
    }

    fun setRepeat(mode: Repeat) {
        if (mode == repeat) return
        repeat = mode
        commit()
    }

    fun addToEnd(entries: List<QueueEntry>) {
        if (collides(entries)) throw InvalidQueueInput("entries")
        if (entries.isEmpty()) return
        for (entry in entries) {
            queue = queue + entry
            insertIntoOrder(entry.entryId)
        }
        ensureCurrent()
        commit()
    }

    fun playNext(entries: List<QueueEntry>) {
        if (collides(entries)) throw InvalidQueueInput("entries")
        if (entries.isEmpty()) return
        val queueIndex = queue.indexOfFirst { it.entryId == current }.let { if (it < 0) 0 else it + 1 }
        var orderIndex = currentOrderIndex()?.plus(1) ?: 0
        val newQueue = queue.toMutableList()
        val newOrder = order.toMutableList()
        entries.forEachIndexed { offset, entry ->
            newQueue.add(queueIndex + offset, entry)
            newOrder.add(orderIndex, entry.entryId)
            orderIndex += 1
        }
        queue = newQueue
        order = if (shuffle) newOrder else queue.map { it.entryId }
        ensureCurrent()
        commit()
    }

    fun moveEntry(entryId: String, toIndex: Int) {
        val from = queue.indexOfFirst { it.entryId == entryId }
        if (from < 0) throw EntryNotFound(entryId)
        val list = queue.toMutableList()
        val moving = list.removeAt(from)
        list.add(toIndex.coerceIn(0, list.size), moving)
        queue = list
        if (!shuffle) order = queue.map { it.entryId }
        commit()
    }

    fun remove(entryId: String) {
        if (queue.none { it.entryId == entryId }) throw EntryNotFound(entryId)
        val wasCurrent = current == entryId
        val orderIndex = order.indexOf(entryId)
        val statusBefore = resumeStatus()
        queue = queue.filter { it.entryId != entryId }
        order = order.filter { it != entryId }
        if (queue.isEmpty()) {
            reset()
        } else if (wasCurrent) {
            val successor = order.getOrNull(orderIndex)
            if (successor != null) {
                goTo(successor, statusBefore)
                return
            }
            current = order.lastOrNull()
            durationMs = currentDuration()
            positionMs = durationMs ?: 0
            status = Status.ENDED
        }
        commit()
    }

    fun clear() {
        if (queue.isEmpty() && status == Status.IDLE) return
        queue = emptyList()
        order = emptyList()
        reset()
        commit()
    }

    fun replaceQueue(entries: List<QueueEntry>, currentEntryId: String) {
        requireUnique(entries, "entries")
        if (entries.none { it.entryId == currentEntryId }) throw InvalidQueueInput("currentEntryId")
        val sameCurrent = current == currentEntryId
        queue = entries
        current = currentEntryId
        rebuildOrder()
        durationMs = currentDuration()
        if (!sameCurrent) positionMs = 0
        if (status == Status.IDLE || status == Status.ENDED) status = Status.PAUSED
        commit()
    }

    // ---- feedback from the player -------------------------------------------------------------

    fun trackEnded() {
        if (current != null) advance(manual = false)
    }

    fun setBuffering(buffering: Boolean) {
        when {
            buffering && status == Status.PLAYING -> status = Status.BUFFERING
            !buffering && status == Status.BUFFERING -> status = Status.PLAYING
            else -> return
        }
        commit()
    }

    fun reportPosition(position: Long) {
        if (current == null || position == positionMs) return
        positionMs = position
        commit()
    }

    fun reportDuration(duration: Long) {
        if (current == null || durationMs == duration) return
        durationMs = duration
        commit()
    }

    fun reportError() {
        if (current == null) return
        status = Status.ERROR
        commit()
    }

    // ---- internals ----------------------------------------------------------------------------

    private fun advance(manual: Boolean) {
        val id = current ?: return
        if (repeat == Repeat.TRACK && !manual) {
            goTo(id, Status.PLAYING)
            return
        }
        val index = currentOrderIndex()
        val following = if (index != null) order.getOrNull(index + 1) else null
        if (following != null) {
            goTo(following, resumeStatus())
            return
        }
        if (repeat == Repeat.QUEUE) {
            startNewCycle(id)
            return
        }
        positionMs = durationMs ?: positionMs
        status = Status.ENDED
        commit()
    }

    private fun startNewCycle(last: String) {
        val all = queue.map { it.entryId }
        var next = if (shuffle) shuffled(all) else all
        if (shuffle && next.size > 1 && next.first() == last) next = next.drop(1) + next.first()
        order = next
        goTo(next.firstOrNull() ?: last, resumeStatus())
    }

    private fun goTo(entryId: String, newStatus: Status) {
        current = entryId
        positionMs = 0
        durationMs = currentDuration()
        status = newStatus
        commit()
    }

    /** Playback continues after a skip when it was running (or failed); a paused queue stays paused. */
    private fun resumeStatus() = if (isActive(status) || status == Status.ERROR) Status.PLAYING else Status.PAUSED

    private fun currentOrderIndex(): Int? = order.indexOf(current).takeIf { it >= 0 }

    private fun currentDuration(): Long? = currentEntry()?.durationMs

    private fun clamp(position: Long) = minOf(position, durationMs ?: Long.MAX_VALUE)

    private fun shuffled(items: List<String>): List<String> {
        val out = items.toMutableList()
        for (i in out.size - 1 downTo 1) {
            val j = rng.below(i + 1)
            val tmp = out[i]
            out[i] = out[j]
            out[j] = tmp
        }
        return out
    }

    private fun rebuildOrder() {
        val all = queue.map { it.entryId }
        val head = current
        order = when {
            !shuffle -> all
            head == null -> shuffled(all)
            else -> listOf(head) + shuffled(all.filter { it != head })
        }
    }

    private fun insertIntoOrder(entryId: String) {
        if (!shuffle) {
            order = queue.map { it.entryId }
            return
        }
        val start = currentOrderIndex()?.plus(1) ?: 0
        val span = order.size - start + 1
        val slot = start + minOf((rng.nextDouble() * span).toInt(), span - 1)
        order = order.toMutableList().also { it.add(slot, entryId) }
    }

    private fun ensureCurrent() {
        if (current != null) return
        current = order.firstOrNull() ?: queue.firstOrNull()?.entryId
        durationMs = currentDuration()
        positionMs = 0
        status = if (current == null) Status.IDLE else Status.PAUSED
    }

    private fun collides(entries: List<QueueEntry>): Boolean {
        val known = queue.map { it.entryId }.toSet()
        return entries.map { it.entryId }.toSet().size != entries.size || entries.any { it.entryId in known }
    }

    private fun requireUnique(entries: List<QueueEntry>, field: String) {
        if (entries.map { it.entryId }.toSet().size != entries.size) throw InvalidQueueInput(field)
    }

    private fun reset() {
        current = null
        positionMs = 0
        durationMs = null
        status = Status.IDLE
    }

    private fun isActive(s: Status) = s == Status.PLAYING || s == Status.BUFFERING || s == Status.LOADING

    private fun commit() {
        revision += 1
    }
}
