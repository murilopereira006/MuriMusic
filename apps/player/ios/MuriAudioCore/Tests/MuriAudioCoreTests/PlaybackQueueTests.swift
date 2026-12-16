import XCTest

@testable import MuriAudioCore

final class PlaybackQueueTests: XCTestCase {
    private func entry(_ id: String, _ duration: Int64? = 10_000) -> QueueEntry {
        QueueEntry(entryId: id, durationMs: duration, track: nil)
    }

    private func loaded() throws -> PlaybackQueue {
        let q = PlaybackQueue(seed: 1)
        try q.load([entry("a", 10_000), entry("b", 20_000), entry("c", 30_000)], startEntryId: "a", position: 0)
        return q
    }

    func testRngMatchesTheTypeScriptMulberry32Sequence() {
        var rng = Mulberry32(seed: 1)
        let got = (0..<3).map { _ in UInt32(rng.nextDouble() * 4_294_967_296.0) }
        XCTAssertEqual(got, [2_693_262_067, 11_749_833, 2_265_367_787])
    }

    func testLoadStartsPausedAndClampsThePosition() throws {
        let q = PlaybackQueue()
        try q.load([entry("a", 10_000)], startEntryId: "a", position: 99_000)
        let s = q.snapshot()
        XCTAssertEqual(s.status, .paused)
        XCTAssertEqual(s.positionMs, 10_000)
        XCTAssertEqual(s.durationMs, 10_000)
    }

    func testLoadRejectsDuplicatesAndUnknownStart() {
        let q = PlaybackQueue()
        XCTAssertThrowsError(try q.load([entry("a"), entry("a")], startEntryId: "a", position: 0)) {
            XCTAssertEqual($0 as? QueueError, .invalidInput("entries"))
        }
        XCTAssertThrowsError(try q.load([entry("a")], startEntryId: "zzz", position: 0)) {
            XCTAssertEqual($0 as? QueueError, .invalidInput("startEntryId"))
        }
    }

    func testRevisionGrowsOnChangesAndNotOnNoOps() throws {
        let q = try loaded()
        let r = q.snapshot().revision
        q.pause()
        XCTAssertEqual(q.snapshot().revision, r)
        q.play()
        XCTAssertGreaterThan(q.snapshot().revision, r)
    }

    func testNextAndPreviousWalkTheQueue() throws {
        let q = try loaded()
        q.play()
        q.next()
        XCTAssertEqual(q.snapshot().currentEntryId, "b")
        XCTAssertEqual(q.snapshot().status, .playing)
        q.previous()
        XCTAssertEqual(q.snapshot().currentEntryId, "a")
    }

    func testPreviousPastTheThresholdRestartsTheTrack() throws {
        let q = try loaded()
        q.next()
        q.reportPosition(5_000)
        q.previous()
        XCTAssertEqual(q.snapshot().currentEntryId, "b")
        XCTAssertEqual(q.snapshot().positionMs, 0)
    }

    func testTheEndOfTheQueueEndsPlaybackUnlessRepeating() throws {
        let q = try loaded()
        q.play(); q.next(); q.next(); q.trackEnded()
        XCTAssertEqual(q.snapshot().status, .ended)

        let r = try loaded()
        r.setRepeat(.queue)
        r.play(); r.next(); r.next(); r.trackEnded()
        XCTAssertEqual(r.snapshot().currentEntryId, "a")
        XCTAssertEqual(r.snapshot().status, .playing)
    }

    func testRepeatTrackReplaysOnNaturalEndButSkipsManually() throws {
        let q = try loaded()
        q.setRepeat(.track)
        q.play()
        q.trackEnded()
        XCTAssertEqual(q.snapshot().currentEntryId, "a")
        q.next()
        XCTAssertEqual(q.snapshot().currentEntryId, "b")
    }

    func testShufflePlaysEveryEntryOncePerCycleStartingWithTheCurrent() throws {
        let q = try loaded()
        q.setShuffle(true)
        var seen = [q.snapshot().currentEntryId]
        for _ in 0..<2 {
            q.next()
            seen.append(q.snapshot().currentEntryId)
        }
        XCTAssertEqual(seen.first, "a")
        XCTAssertEqual(Set(seen.compactMap { $0 }), ["a", "b", "c"])
    }

    func testPlayNextInsertsRightAfterTheCurrentEntry() throws {
        let q = try loaded()
        try q.playNext([entry("x")])
        XCTAssertEqual(q.snapshot().queue.map(\.entryId), ["a", "x", "b", "c"])
    }

    func testAddToEndRejectsCollidingIds() throws {
        let q = try loaded()
        XCTAssertThrowsError(try q.addToEnd([entry("a")])) {
            XCTAssertEqual($0 as? QueueError, .invalidInput("entries"))
        }
    }

    func testRemovingTheCurrentEntryMovesToItsSuccessor() throws {
        let q = try loaded()
        q.play()
        try q.remove("a")
        XCTAssertEqual(q.snapshot().currentEntryId, "b")
        XCTAssertEqual(q.snapshot().status, .playing)
    }

    func testRemovingTheLastEntryResetsToIdle() throws {
        let q = PlaybackQueue()
        try q.load([entry("a")], startEntryId: "a", position: 0)
        try q.remove("a")
        XCTAssertEqual(q.snapshot().status, .idle)
        XCTAssertNil(q.snapshot().currentEntryId)
    }

    func testMoveAndClear() throws {
        let q = try loaded()
        try q.moveEntry("c", toIndex: 0)
        XCTAssertEqual(q.snapshot().queue.map(\.entryId), ["c", "a", "b"])
        q.clear()
        XCTAssertEqual(q.snapshot().status, .idle)
        XCTAssertTrue(q.snapshot().queue.isEmpty)
    }

    func testBufferingOnlyAppliesWhilePlaying() throws {
        let q = try loaded()
        q.setBuffering(true)
        XCTAssertEqual(q.snapshot().status, .paused)
        q.play()
        q.setBuffering(true)
        XCTAssertEqual(q.snapshot().status, .buffering)
        q.setBuffering(false)
        XCTAssertEqual(q.snapshot().status, .playing)
    }

    func testErrorsSurfaceAndASkipRecovers() throws {
        let q = try loaded()
        q.play()
        q.reportError()
        XCTAssertEqual(q.snapshot().status, .error)
        q.next()
        XCTAssertEqual(q.snapshot().status, .playing)
    }
}
