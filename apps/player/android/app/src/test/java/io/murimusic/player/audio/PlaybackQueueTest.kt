package io.murimusic.player.audio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class PlaybackQueueTest {
    private fun entry(id: String, duration: Long? = 10_000) = QueueEntry(id, duration)

    private fun loaded(): PlaybackQueue = PlaybackQueue(1).apply {
        load(listOf(entry("a", 10_000), entry("b", 20_000), entry("c", 30_000)), "a", 0)
    }

    @Test
    fun rngMatchesTheTypeScriptMulberry32Sequence() {
        val rng = Rng(1)
        val got = (0 until 3).map { (rng.nextDouble() * 4294967296.0).toLong() }
        assertEquals(listOf(2_693_262_067L, 11_749_833L, 2_265_367_787L), got)
    }

    @Test
    fun loadStartsPausedAndClampsThePosition() {
        val q = PlaybackQueue(1)
        q.load(listOf(entry("a", 10_000)), "a", 99_000)
        val s = q.snapshot()
        assertEquals(Status.PAUSED, s.status)
        assertEquals(10_000L, s.positionMs)
        assertEquals(10_000L, s.durationMs)
    }

    @Test
    fun loadRejectsDuplicatesAndUnknownStart() {
        val q = PlaybackQueue(1)
        try {
            q.load(listOf(entry("a"), entry("a")), "a", 0)
            fail("duplicates must be rejected")
        } catch (e: InvalidQueueInput) {
            assertEquals("entries", e.field)
        }
        try {
            q.load(listOf(entry("a")), "zzz", 0)
            fail("unknown start must be rejected")
        } catch (e: InvalidQueueInput) {
            assertEquals("startEntryId", e.field)
        }
    }

    @Test
    fun revisionGrowsOnChangesAndNotOnNoOps() {
        val q = loaded()
        val r = q.snapshot().revision
        q.pause()
        assertEquals(r, q.snapshot().revision)
        q.play()
        assertTrue(q.snapshot().revision > r)
    }

    @Test
    fun nextAndPreviousWalkTheQueue() {
        val q = loaded()
        q.play()
        q.next()
        assertEquals("b", q.snapshot().currentEntryId)
        assertEquals(Status.PLAYING, q.snapshot().status)
        q.previous()
        assertEquals("a", q.snapshot().currentEntryId)
    }

    @Test
    fun previousPastTheThresholdRestartsTheTrack() {
        val q = loaded()
        q.next()
        q.reportPosition(5_000)
        q.previous()
        assertEquals("b", q.snapshot().currentEntryId)
        assertEquals(0L, q.snapshot().positionMs)
    }

    @Test
    fun theEndOfTheQueueEndsPlaybackUnlessRepeating() {
        val q = loaded()
        q.play()
        q.next(); q.next(); q.trackEnded()
        assertEquals(Status.ENDED, q.snapshot().status)

        val r = loaded()
        r.setRepeat(Repeat.QUEUE)
        r.play()
        r.next(); r.next(); r.trackEnded()
        assertEquals("a", r.snapshot().currentEntryId)
        assertEquals(Status.PLAYING, r.snapshot().status)
    }

    @Test
    fun repeatTrackReplaysOnNaturalEndButSkipsManually() {
        val q = loaded()
        q.setRepeat(Repeat.TRACK)
        q.play()
        q.trackEnded()
        assertEquals("a", q.snapshot().currentEntryId)
        q.next()
        assertEquals("b", q.snapshot().currentEntryId)
    }

    @Test
    fun shufflePlaysEveryEntryOncePerCycleStartingWithTheCurrent() {
        val q = loaded()
        q.setShuffle(true)
        val seen = mutableListOf(q.snapshot().currentEntryId)
        repeat(2) { q.next(); seen.add(q.snapshot().currentEntryId) }
        assertEquals("a", seen.first())
        assertEquals(setOf("a", "b", "c"), seen.toSet())
    }

    @Test
    fun playNextInsertsRightAfterTheCurrentEntry() {
        val q = loaded()
        q.playNext(listOf(entry("x")))
        assertEquals(listOf("a", "x", "b", "c"), q.snapshot().queue.map { it.entryId })
    }

    @Test
    fun addToEndRejectsCollidingIds() {
        val q = loaded()
        try {
            q.addToEnd(listOf(entry("a")))
            fail("id collision must be rejected")
        } catch (e: InvalidQueueInput) {
            assertEquals("entries", e.field)
        }
    }

    @Test
    fun removingTheCurrentEntryMovesToItsSuccessor() {
        val q = loaded()
        q.play()
        q.remove("a")
        assertEquals("b", q.snapshot().currentEntryId)
        assertEquals(Status.PLAYING, q.snapshot().status)
    }

    @Test
    fun removingTheLastEntryResetsToIdle() {
        val q = PlaybackQueue(1)
        q.load(listOf(entry("a")), "a", 0)
        q.remove("a")
        val s = q.snapshot()
        assertEquals(Status.IDLE, s.status)
        assertNull(s.currentEntryId)
    }

    @Test
    fun moveAndClear() {
        val q = loaded()
        q.moveEntry("c", 0)
        assertEquals(listOf("c", "a", "b"), q.snapshot().queue.map { it.entryId })
        q.clear()
        assertEquals(Status.IDLE, q.snapshot().status)
        assertTrue(q.snapshot().queue.isEmpty())
    }

    @Test
    fun bufferingOnlyAppliesWhilePlaying() {
        val q = loaded()
        q.setBuffering(true)
        assertEquals(Status.PAUSED, q.snapshot().status)
        q.play()
        q.setBuffering(true)
        assertEquals(Status.BUFFERING, q.snapshot().status)
        q.setBuffering(false)
        assertEquals(Status.PLAYING, q.snapshot().status)
    }

    @Test
    fun errorsSurfaceAndASkipRecovers() {
        val q = loaded()
        q.play()
        q.reportError()
        assertEquals(Status.ERROR, q.snapshot().status)
        q.next()
        assertEquals(Status.PLAYING, q.snapshot().status)
    }
}
