import Capacitor
import Foundation

/// Capacitor bridge for the native engine. Mirrors the desktop commands one to one and pushes state through
/// the `state` event; see packages/audio/src/native-engine.ts and the Android plugin for the other sides.
/// NOT compiled or run in this repository's CI (needs macOS + Xcode).
@objc(MuriAudioPlugin)
public class MuriAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MuriAudioPlugin"
    public let jsName = "MuriAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        "load", "replaceQueue", "addToEnd", "playNext", "play", "pause", "stop", "seek", "next", "previous",
        "setShuffle", "setRepeat", "moveEntry", "removeEntry", "clear", "getState",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private lazy var controller = PlayerController()
    private var unsubscribe: (() -> Void)?

    override public func load() {
        unsubscribe = controller.addListener { [weak self] in self?.notifyListeners("state", data: Self.json($0)) }
    }

    deinit { unsubscribe?() }

    /// Runs on the main thread, rejects invalid input, resolves with the new state.
    private func run(_ call: CAPPluginCall, _ block: @escaping (PlayerController) throws -> PlaybackSnapshot) {
        DispatchQueue.main.async {
            do {
                call.resolve(Self.json(try block(self.controller)))
            } catch QueueError.invalidInput(let field) {
                call.reject("invalid input: \(field)")
            } catch QueueError.notFound {
                call.reject("entry not found")
            } catch {
                call.reject("playback error")
            }
        }
    }

    @objc func load(_ call: CAPPluginCall) {
        guard let start = call.getString("startEntryId") else { return call.reject("startEntryId required") }
        let entries = Self.entries(call.getArray("entries"))
        let sources = Self.sources(call.getObject("sources"))
        let position = Int64(call.getInt("positionMs") ?? 0)
        run(call) { try $0.load(entries, start: start, position: position, sources: sources) }
    }

    @objc func replaceQueue(_ call: CAPPluginCall) {
        guard let current = call.getString("currentEntryId") else { return call.reject("currentEntryId required") }
        let entries = Self.entries(call.getArray("entries"))
        let sources = Self.sources(call.getObject("sources"))
        run(call) { try $0.replaceQueue(entries, current: current, sources: sources) }
    }

    @objc func addToEnd(_ call: CAPPluginCall) {
        let entries = Self.entries(call.getArray("entries"))
        let sources = Self.sources(call.getObject("sources"))
        run(call) { try $0.addToEnd(entries, sources: sources) }
    }

    @objc func playNext(_ call: CAPPluginCall) {
        let entries = Self.entries(call.getArray("entries"))
        let sources = Self.sources(call.getObject("sources"))
        run(call) { try $0.playNext(entries, sources: sources) }
    }

    @objc func play(_ call: CAPPluginCall) { run(call) { $0.play() } }
    @objc func pause(_ call: CAPPluginCall) { run(call) { $0.pause() } }
    @objc func stop(_ call: CAPPluginCall) { run(call) { $0.stop() } }
    @objc func next(_ call: CAPPluginCall) { run(call) { $0.next() } }
    @objc func previous(_ call: CAPPluginCall) { run(call) { $0.previous() } }
    @objc func clear(_ call: CAPPluginCall) { run(call) { $0.clear() } }
    @objc func getState(_ call: CAPPluginCall) { run(call) { $0.snapshot() } }

    @objc func seek(_ call: CAPPluginCall) {
        guard let position = call.getInt("positionMs") else { return call.reject("positionMs required") }
        run(call) { $0.seek(Int64(position)) }
    }

    @objc func setShuffle(_ call: CAPPluginCall) {
        guard let enabled = call.getBool("enabled") else { return call.reject("enabled required") }
        run(call) { $0.setShuffle(enabled) }
    }

    @objc func setRepeat(_ call: CAPPluginCall) {
        guard let raw = call.getString("mode"), let mode = RepeatMode(rawValue: raw) else {
            return call.reject("invalid repeat mode")
        }
        run(call) { $0.setRepeat(mode) }
    }

    @objc func moveEntry(_ call: CAPPluginCall) {
        guard let id = call.getString("entryId"), let to = call.getInt("toIndex") else {
            return call.reject("entryId and toIndex required")
        }
        run(call) { try $0.moveEntry(id, to: to) }
    }

    @objc func removeEntry(_ call: CAPPluginCall) {
        guard let id = call.getString("entryId") else { return call.reject("entryId required") }
        run(call) { try $0.removeEntry(id) }
    }

    // MARK: JSON <-> model

    static func entries(_ raw: JSArray?) -> [QueueEntry] {
        (raw ?? []).compactMap { item in
            guard let object = item as? [String: Any], let id = object["entryId"] as? String else { return nil }
            let track = object["track"] as? [String: Any]
            let duration = (track?["durationMs"] as? NSNumber)?.int64Value
            return QueueEntry(entryId: id, durationMs: duration, track: track)
        }
    }

    static func sources(_ raw: JSObject?) -> [String: String] {
        (raw ?? [:]).compactMapValues { $0 as? String }
    }

    static func json(_ s: PlaybackSnapshot) -> JSObject {
        var out: JSObject = [
            "queue": s.queue.map { ["entryId": $0.entryId, "track": $0.track ?? NSNull()] as [String: Any] },
            "positionMs": s.positionMs,
            "status": s.status.rawValue,
            "shuffle": s.shuffle,
            "repeat": s.repeatMode.rawValue,
            "revision": s.revision,
        ]
        out["currentEntryId"] = s.currentEntryId ?? NSNull()
        out["durationMs"] = s.durationMs ?? NSNull()
        return out
    }
}
