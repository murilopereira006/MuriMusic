import Foundation

/// One queue slot. `track` is the opaque JSON object from JS, handed back unchanged in state events.
struct QueueEntry {
    let entryId: String
    let durationMs: Int64?
    let track: Any?
}

enum PlaybackStatus: String { case idle, loading, playing, paused, buffering, ended, error }

enum RepeatMode: String { case off, queue, track }

struct PlaybackSnapshot {
    let queue: [QueueEntry]
    let currentEntryId: String?
    let positionMs: Int64
    let durationMs: Int64?
    let status: PlaybackStatus
    let shuffle: Bool
    let repeatMode: RepeatMode
    let revision: Int64
}

enum QueueError: Error, Equatable {
    case invalidInput(String)
    case notFound(String)
}

/// mulberry32, bit-identical to packages/audio/src/rng.ts, so shuffle orders match the TypeScript model.
struct Mulberry32 {
    private var state: UInt32

    init(seed: UInt32) { state = seed }

    mutating func nextDouble() -> Double {
        state = state &+ 0x6D2B_79F5
        var t = state
        t = (t ^ (t >> 15)) &* (t | 1)
        t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
        return Double(t ^ (t >> 14)) / 4_294_967_296.0
    }

    mutating func below(_ n: Int) -> Int { min(Int(nextDouble() * Double(n)), max(n - 1, 0)) }
}

/// Playback queue and state machine. A Swift port of PlaybackMachine (packages/audio), of the Rust `queue.rs`
/// and of the Kotlin `PlaybackQueue`; the TypeScript model defines the semantics. Foundation only.
final class PlaybackQueue {
    static let restartThresholdMs: Int64 = 3000

    private var rng: Mulberry32
    private var queue: [QueueEntry] = []
    private var order: [String] = []
    private var current: String?
    private var positionMs: Int64 = 0
    private var durationMs: Int64?
    private var status: PlaybackStatus = .idle
    private var shuffle = false
    private var repeatMode: RepeatMode = .off
    private var revision: Int64 = 0

    init(seed: UInt32 = 1) { rng = Mulberry32(seed: seed) }

    func snapshot() -> PlaybackSnapshot {
        PlaybackSnapshot(
            queue: queue, currentEntryId: current, positionMs: positionMs, durationMs: durationMs,
            status: status, shuffle: shuffle, repeatMode: repeatMode, revision: revision)
    }

    func currentEntry() -> QueueEntry? { queue.first { $0.entryId == current } }

    // MARK: commands

    /// Loads a queue paused at `position`. There is never an autoplay after a restore.
    func load(_ entries: [QueueEntry], startEntryId: String, position: Int64) throws {
        try requireUnique(entries, field: "entries")
        guard entries.contains(where: { $0.entryId == startEntryId }) else {
            throw QueueError.invalidInput("startEntryId")
        }
        queue = entries
        current = startEntryId
        rebuildOrder()
        durationMs = currentDuration()
        positionMs = clamp(position)
        status = .paused
        commit()
    }

    func play() {
        guard let id = current else { return }
        if status == .ended {
            goTo(order.first ?? id, .playing)
            return
        }
        if isActive(status) { return }
        status = .playing
        commit()
    }

    func pause() {
        guard isActive(status) else { return }
        status = .paused
        commit()
    }

    func stop() {
        guard current != nil else { return }
        positionMs = 0
        status = .paused
        commit()
    }

    func seek(_ position: Int64) {
        guard current != nil else { return }
        let next = clamp(position)
        if next == positionMs { return }
        positionMs = next
        commit()
    }

    func next() {
        if current != nil { advance(manual: true) }
    }

    func previous() {
        guard let id = current else { return }
        if positionMs > Self.restartThresholdMs {
            seek(0)
            return
        }
        if let index = currentOrderIndex(), index > 0 {
            goTo(order[index - 1], resumeStatus())
        } else if repeatMode == .queue {
            goTo(order.last ?? id, resumeStatus())
        } else {
            seek(0)
        }
    }

    func setShuffle(_ enabled: Bool) {
        if enabled == shuffle { return }
        shuffle = enabled
        rebuildOrder()
        commit()
    }

    func setRepeat(_ mode: RepeatMode) {
        if mode == repeatMode { return }
        repeatMode = mode
        commit()
    }

    func addToEnd(_ entries: [QueueEntry]) throws {
        if collides(entries) { throw QueueError.invalidInput("entries") }
        if entries.isEmpty { return }
        for entry in entries {
            queue.append(entry)
            insertIntoOrder(entry.entryId)
        }
        ensureCurrent()
        commit()
    }

    func playNext(_ entries: [QueueEntry]) throws {
        if collides(entries) { throw QueueError.invalidInput("entries") }
        if entries.isEmpty { return }
        let queueIndex = queue.firstIndex { $0.entryId == current }.map { $0 + 1 } ?? 0
        var orderIndex = currentOrderIndex().map { $0 + 1 } ?? 0
        for (offset, entry) in entries.enumerated() {
            queue.insert(entry, at: queueIndex + offset)
            order.insert(entry.entryId, at: orderIndex)
            orderIndex += 1
        }
        if !shuffle { order = queue.map(\.entryId) }
        ensureCurrent()
        commit()
    }

    func moveEntry(_ entryId: String, toIndex: Int) throws {
        guard let from = queue.firstIndex(where: { $0.entryId == entryId }) else {
            throw QueueError.notFound(entryId)
        }
        let moving = queue.remove(at: from)
        queue.insert(moving, at: min(max(toIndex, 0), queue.count))
        if !shuffle { order = queue.map(\.entryId) }
        commit()
    }

    func remove(_ entryId: String) throws {
        guard queue.contains(where: { $0.entryId == entryId }) else { throw QueueError.notFound(entryId) }
        let wasCurrent = current == entryId
        let orderIndex = order.firstIndex(of: entryId)
        let statusBefore = resumeStatus()
        queue.removeAll { $0.entryId == entryId }
        order.removeAll { $0 == entryId }
        if queue.isEmpty {
            reset()
        } else if wasCurrent {
            if let index = orderIndex, index < order.count {
                goTo(order[index], statusBefore)
                return
            }
            current = order.last
            durationMs = currentDuration()
            positionMs = durationMs ?? 0
            status = .ended
        }
        commit()
    }

    func clear() {
        if queue.isEmpty && status == .idle { return }
        queue = []
        order = []
        reset()
        commit()
    }

    func replaceQueue(_ entries: [QueueEntry], currentEntryId: String) throws {
        try requireUnique(entries, field: "entries")
        guard entries.contains(where: { $0.entryId == currentEntryId }) else {
            throw QueueError.invalidInput("currentEntryId")
        }
        let sameCurrent = current == currentEntryId
        queue = entries
        current = currentEntryId
        rebuildOrder()
        durationMs = currentDuration()
        if !sameCurrent { positionMs = 0 }
        if status == .idle || status == .ended { status = .paused }
        commit()
    }

    // MARK: feedback from the player

    func trackEnded() {
        if current != nil { advance(manual: false) }
    }

    func setBuffering(_ buffering: Bool) {
        if buffering && status == .playing {
            status = .buffering
        } else if !buffering && status == .buffering {
            status = .playing
        } else {
            return
        }
        commit()
    }

    func reportPosition(_ position: Int64) {
        guard current != nil, position != positionMs else { return }
        positionMs = position
        commit()
    }

    func reportDuration(_ duration: Int64) {
        guard current != nil, durationMs != duration else { return }
        durationMs = duration
        commit()
    }

    func reportError() {
        guard current != nil else { return }
        status = .error
        commit()
    }

    // MARK: internals

    private func advance(manual: Bool) {
        guard let id = current else { return }
        if repeatMode == .track && !manual {
            goTo(id, .playing)
            return
        }
        if let index = currentOrderIndex(), index + 1 < order.count {
            goTo(order[index + 1], resumeStatus())
            return
        }
        if repeatMode == .queue {
            startNewCycle(last: id)
            return
        }
        positionMs = durationMs ?? positionMs
        status = .ended
        commit()
    }

    private func startNewCycle(last: String) {
        let all = queue.map(\.entryId)
        var next = shuffle ? shuffled(all) : all
        if shuffle, next.count > 1, next.first == last { next.append(next.removeFirst()) }
        order = next
        goTo(next.first ?? last, resumeStatus())
    }

    private func goTo(_ entryId: String, _ newStatus: PlaybackStatus) {
        current = entryId
        positionMs = 0
        durationMs = currentDuration()
        status = newStatus
        commit()
    }

    /// Playback continues after a skip when it was running (or failed); a paused queue stays paused.
    private func resumeStatus() -> PlaybackStatus { isActive(status) || status == .error ? .playing : .paused }

    private func currentOrderIndex() -> Int? { current.flatMap { order.firstIndex(of: $0) } }

    private func currentDuration() -> Int64? { currentEntry()?.durationMs }

    private func clamp(_ position: Int64) -> Int64 { min(position, durationMs ?? Int64.max) }

    private func shuffled(_ items: [String]) -> [String] {
        var out = items
        var i = out.count - 1
        while i >= 1 {
            let j = rng.below(i + 1)
            out.swapAt(i, j)
            i -= 1
        }
        return out
    }

    private func rebuildOrder() {
        let all = queue.map(\.entryId)
        if !shuffle {
            order = all
        } else if let head = current {
            order = [head] + shuffled(all.filter { $0 != head })
        } else {
            order = shuffled(all)
        }
    }

    private func insertIntoOrder(_ entryId: String) {
        if !shuffle {
            order = queue.map(\.entryId)
            return
        }
        let start = currentOrderIndex().map { $0 + 1 } ?? 0
        let span = order.count - start + 1
        let slot = start + min(Int(rng.nextDouble() * Double(span)), span - 1)
        order.insert(entryId, at: slot)
    }

    private func ensureCurrent() {
        if current != nil { return }
        current = order.first ?? queue.first?.entryId
        durationMs = currentDuration()
        positionMs = 0
        status = current == nil ? .idle : .paused
    }

    private func collides(_ entries: [QueueEntry]) -> Bool {
        let known = Set(queue.map(\.entryId))
        return Set(entries.map(\.entryId)).count != entries.count || entries.contains { known.contains($0.entryId) }
    }

    private func requireUnique(_ entries: [QueueEntry], field: String) throws {
        if Set(entries.map(\.entryId)).count != entries.count { throw QueueError.invalidInput(field) }
    }

    private func reset() {
        current = nil
        positionMs = 0
        durationMs = nil
        status = .idle
    }

    private func isActive(_ s: PlaybackStatus) -> Bool { s == .playing || s == .buffering || s == .loading }

    private func commit() { revision += 1 }
}
