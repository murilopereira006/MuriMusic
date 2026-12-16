import AVFoundation
import Foundation
import MediaPlayer

/// Couples `PlaybackQueue` to one `AVPlayer`. The queue is the authority: after every command the change
/// between queue states becomes player calls, so AVPlayer only ever holds a single item. Handles the
/// audio session, interruptions (calls, Siri, alarms), route changes (headphones/Bluetooth unplugged),
/// lock-screen / Control Center / headset remote commands and Now Playing info.
/// Main-thread only. NOT compiled or run in this repository's CI (needs macOS + Xcode).
final class PlayerController: NSObject {
    private let queue: PlaybackQueue
    private let player = AVPlayer()
    private var sources: [String: String] = [:]
    private var listeners: [UUID: (PlaybackSnapshot) -> Void] = [:]
    private var loaded: String?
    private var lastPublished: Int64 = -1
    private var timeObserver: Any?
    private var endObserver: NSObjectProtocol?
    private var statusObservation: NSKeyValueObservation?
    private var rateObservation: NSKeyValueObservation?
    private var itemObservation: NSKeyValueObservation?

    init(queue: PlaybackQueue = PlaybackQueue(seed: UInt32.random(in: 1...UInt32.max))) {
        self.queue = queue
        super.init()
        configureSession()
        observeSystemEvents()
        configureRemoteCommands()
        timeObserver = player.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main
        ) { [weak self] time in
            guard let self, self.player.rate > 0, time.isNumeric else { return }
            self.queue.reportPosition(Int64(time.seconds * 1000))
            self.publish()
        }
    }

    deinit {
        if let timeObserver { player.removeTimeObserver(timeObserver) }
        NotificationCenter.default.removeObserver(self)
    }

    func snapshot() -> PlaybackSnapshot { queue.snapshot() }

    func addListener(_ listener: @escaping (PlaybackSnapshot) -> Void) -> () -> Void {
        let id = UUID()
        listeners[id] = listener
        return { [weak self] in self?.listeners[id] = nil }
    }

    // MARK: commands (each returns the new snapshot)

    @discardableResult
    func load(_ entries: [QueueEntry], start: String, position: Int64, sources new: [String: String]) throws
        -> PlaybackSnapshot
    {
        try command { self.sources.merge(new) { $1 }; try self.queue.load(entries, startEntryId: start, position: position) }
    }

    @discardableResult
    func replaceQueue(_ entries: [QueueEntry], current: String, sources new: [String: String]) throws
        -> PlaybackSnapshot
    {
        try command { self.sources.merge(new) { $1 }; try self.queue.replaceQueue(entries, currentEntryId: current) }
    }

    @discardableResult
    func addToEnd(_ entries: [QueueEntry], sources new: [String: String]) throws -> PlaybackSnapshot {
        try command { self.sources.merge(new) { $1 }; try self.queue.addToEnd(entries) }
    }

    @discardableResult
    func playNext(_ entries: [QueueEntry], sources new: [String: String]) throws -> PlaybackSnapshot {
        try command { self.sources.merge(new) { $1 }; try self.queue.playNext(entries) }
    }

    @discardableResult func play() -> PlaybackSnapshot { activateSession(); return plain { self.queue.play() } }
    @discardableResult func pause() -> PlaybackSnapshot { plain { self.queue.pause() } }
    @discardableResult func stop() -> PlaybackSnapshot { plain { self.queue.stop() } }
    @discardableResult func seek(_ ms: Int64) -> PlaybackSnapshot { plain { self.queue.seek(ms) } }
    @discardableResult func next() -> PlaybackSnapshot { plain { self.queue.next() } }
    @discardableResult func previous() -> PlaybackSnapshot { plain { self.queue.previous() } }
    @discardableResult func setShuffle(_ on: Bool) -> PlaybackSnapshot { plain { self.queue.setShuffle(on) } }
    @discardableResult func setRepeat(_ mode: RepeatMode) -> PlaybackSnapshot { plain { self.queue.setRepeat(mode) } }
    @discardableResult func clear() -> PlaybackSnapshot { plain { self.queue.clear() } }

    @discardableResult
    func moveEntry(_ id: String, to index: Int) throws -> PlaybackSnapshot {
        try command { try self.queue.moveEntry(id, toIndex: index) }
    }

    @discardableResult
    func removeEntry(_ id: String) throws -> PlaybackSnapshot { try command { try self.queue.remove(id) } }

    private func plain(_ change: () -> Void) -> PlaybackSnapshot {
        // The closure cannot throw, so `try!` cannot trap; `command` is only generic over throwing.
        (try? command(change)) ?? queue.snapshot()
    }

    private func command(_ change: () throws -> Void) throws -> PlaybackSnapshot {
        let before = queue.snapshot()
        try change()
        syncPlayer(before: before)
        publish()
        return queue.snapshot()
    }

    /// Turns the change between two queue states into player calls.
    private func syncPlayer(before: PlaybackSnapshot) {
        let now = queue.snapshot()
        guard let current = now.currentEntryId else {
            if loaded != nil { player.pause(); player.replaceCurrentItem(with: nil) }
            loaded = nil
            updateNowPlaying()
            return
        }
        let wantsPlay = [.playing, .buffering, .loading].contains(now.status)
        if loaded != current || before.currentEntryId != current || (before.status == .ended && wantsPlay) {
            guard let raw = sources[current], let url = Self.url(for: raw) else {
                // No way to play this entry: surface the error instead of pretending to play.
                loaded = nil
                queue.reportError()
                return
            }
            attach(item: AVPlayerItem(url: url))
            loaded = current
            if now.positionMs > 0 {
                player.seek(to: CMTime(value: now.positionMs, timescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero)
            }
            if wantsPlay { player.play() } else { player.pause() }
            updateNowPlaying()
            return
        }
        if now.positionMs != before.positionMs {
            player.seek(to: CMTime(value: now.positionMs, timescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero)
        }
        if before.status != now.status {
            switch now.status {
            case .playing, .buffering, .loading: player.play()
            case .paused: player.pause()
            case .idle, .ended, .error: player.pause()
            }
        }
        updateNowPlaying()
    }

    /// Local files are plain paths or file:// URLs; everything else must be an http(s) URL.
    static func url(for raw: String) -> URL? {
        if raw.hasPrefix("http://") || raw.hasPrefix("https://") || raw.hasPrefix("file://") { return URL(string: raw) }
        return raw.hasPrefix("/") ? URL(fileURLWithPath: raw) : nil
    }

    private func attach(item: AVPlayerItem) {
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            let before = self.queue.snapshot()
            self.queue.trackEnded()
            self.syncPlayer(before: before)
            self.publish()
        }
        statusObservation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                switch item.status {
                case .readyToPlay:
                    if item.duration.isNumeric { self.queue.reportDuration(Int64(item.duration.seconds * 1000)) }
                case .failed:
                    self.loaded = nil
                    self.queue.reportError()
                default: break
                }
                self.publish()
            }
        }
        itemObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self] player, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                switch player.timeControlStatus {
                case .waitingToPlayAtSpecifiedRate: self.queue.setBuffering(true)
                case .playing: self.queue.setBuffering(false)
                default: break
                }
                self.publish()
            }
        }
        player.replaceCurrentItem(with: item)
    }

    private func publish() {
        let state = queue.snapshot()
        guard state.revision != lastPublished else { return }
        lastPublished = state.revision
        for listener in listeners.values { listener(state) }
    }

    // MARK: audio session, interruptions, routes

    private func configureSession() {
        // `.playback` keeps audio running with the screen locked and in the background (needs the "audio"
        // background mode in Info.plist) and ignores the silent switch, as music players do.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [])
    }

    private func activateSession() { try? AVAudioSession.sharedInstance().setActive(true) }

    private func observeSystemEvents() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interruption(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(routeChange(_:)), name: AVAudioSession.routeChangeNotification, object: nil)
    }

    @objc private func interruption(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: raw)
        else { return }
        switch type {
        case .began:
            // The system already paused the player; mirror it so the UI shows "paused".
            if [.playing, .buffering].contains(queue.snapshot().status) { _ = pause() }
        case .ended:
            let flags = (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt) ?? 0
            // Only resume when the system says it is appropriate (a finished call), never after another app took over.
            if AVAudioSession.InterruptionOptions(rawValue: flags).contains(.shouldResume) {
                activateSession()
                _ = play()
            }
        @unknown default: break
        }
    }

    @objc private func routeChange(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
            AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable
        else { return }
        // Headphones or a Bluetooth sink went away: pause instead of blasting the speaker.
        if [.playing, .buffering].contains(queue.snapshot().status) { _ = pause() }
    }

    // MARK: lock screen / Control Center / headset

    private func configureRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        func bind(_ command: MPRemoteCommand, _ action: @escaping () -> Void) {
            command.isEnabled = true
            command.addTarget { _ in action(); return .success }
        }
        bind(center.playCommand) { [weak self] in _ = self?.play() }
        bind(center.pauseCommand) { [weak self] in _ = self?.pause() }
        bind(center.nextTrackCommand) { [weak self] in _ = self?.next() }
        bind(center.previousTrackCommand) { [weak self] in _ = self?.previous() }
        center.togglePlayPauseCommand.isEnabled = true
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self else { return .commandFailed }
            if [.playing, .buffering].contains(self.queue.snapshot().status) { _ = self.pause() } else { _ = self.play() }
            return .success
        }
        center.changePlaybackPositionCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let self, let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            _ = self.seek(Int64(event.positionTime * 1000))
            return .success
        }
    }

    private func updateNowPlaying() {
        let state = queue.snapshot()
        guard state.currentEntryId != nil, let track = queue.currentEntry()?.track as? [String: Any] else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track["title"] as? String ?? "",
            MPMediaItemPropertyArtist: track["artist"] as? String ?? "",
            MPNowPlayingInfoPropertyElapsedPlaybackTime: Double(state.positionMs) / 1000,
            MPNowPlayingInfoPropertyPlaybackRate: state.status == .playing ? 1.0 : 0.0,
        ]
        if let album = track["album"] as? String { info[MPMediaItemPropertyAlbumTitle] = album }
        if let duration = state.durationMs { info[MPMediaItemPropertyPlaybackDuration] = Double(duration) / 1000 }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }
}
