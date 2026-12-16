import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { QueueEntry, Track } from '@murimusic/core';
import { PlaybackMachine } from './playback-machine';

const track = (id: string, durationMs = 200_000): Track => ({
  id,
  title: `T-${id}`,
  artist: 'A',
  durationMs,
});
const entry = (entryId: string, trackId = entryId): QueueEntry => ({
  entryId,
  track: track(trackId),
});
const entries = (...ids: string[]): QueueEntry[] => ids.map((id) => entry(id));
const ids = (m: PlaybackMachine): string[] => m.getState().queue.map((e) => e.entryId);

function loaded(...queueIds: string[]): PlaybackMachine {
  const m = new PlaybackMachine({ seed: 7 });
  m.load(entries(...queueIds), queueIds[0] ?? '', 0);
  return m;
}

describe('load', () => {
  it('prepares a paused queue without autoplay', () => {
    const m = new PlaybackMachine({ seed: 1 });
    expect(m.load(entries('a', 'b', 'c'), 'b', 1500).ok).toBe(true);
    expect(m.getState()).toMatchObject({
      currentEntryId: 'b',
      positionMs: 1500,
      status: 'paused',
      shuffle: false,
      repeat: 'off',
    });
  });

  it('clamps the restored position into the track duration', () => {
    const m = new PlaybackMachine({ seed: 1 });
    m.load(entries('a'), 'a', 9_999_999);
    expect(m.getState().positionMs).toBe(200_000);
  });

  it('rejects unknown start entries and duplicate entry ids', () => {
    const m = new PlaybackMachine({ seed: 1 });
    expect(m.load(entries('a'), 'zzz', 0)).toEqual({
      ok: false,
      error: { kind: 'invalid_input', field: 'startEntryId' },
    });
    expect(m.load([entry('a'), entry('a')], 'a', 0)).toEqual({
      ok: false,
      error: { kind: 'invalid_input', field: 'entries' },
    });
  });

  it('allows the same track several times under different entry ids', () => {
    const m = new PlaybackMachine({ seed: 1 });
    expect(m.load([entry('e1', 't'), entry('e2', 't')], 'e2', 0).ok).toBe(true);
    expect(m.getState().currentEntryId).toBe('e2');
  });
});

describe('transport', () => {
  it('plays, pauses and seeks within bounds', () => {
    const m = loaded('a', 'b');
    m.play();
    expect(m.getState().status).toBe('playing');
    m.seek(50_000);
    expect(m.getState().positionMs).toBe(50_000);
    m.seek(-5);
    expect(m.getState().positionMs).toBe(0);
    m.seek(10 ** 9);
    expect(m.getState().positionMs).toBe(200_000);
    m.pause();
    expect(m.getState().status).toBe('paused');
  });

  it('ignores play on an empty queue', () => {
    const m = new PlaybackMachine({ seed: 1 });
    m.play();
    expect(m.getState().status).toBe('idle');
  });

  it('increments the revision on every state change and never decreases', () => {
    const m = loaded('a', 'b');
    const revisions = [m.getState().revision];
    m.play();
    revisions.push(m.getState().revision);
    m.next();
    revisions.push(m.getState().revision);
    m.pause();
    revisions.push(m.getState().revision);
    expect(revisions).toEqual([...revisions].sort((x, y) => x - y));
    expect(new Set(revisions).size).toBe(revisions.length);
  });

  it('does not notify or bump the revision for no-op commands', () => {
    const m = loaded('a');
    m.pause();
    const before = m.getState().revision;
    m.pause();
    expect(m.getState().revision).toBe(before);
  });

  it('notifies subscribers and supports unsubscribing', () => {
    const m = loaded('a', 'b');
    const seen: number[] = [];
    const off = m.subscribe((s) => seen.push(s.revision));
    m.play();
    off();
    m.pause();
    expect(seen).toHaveLength(1);
  });

  it('tracks engine feedback: buffering, position, duration and errors', () => {
    const m = loaded('a');
    m.play();
    m.setBuffering(true);
    expect(m.getState().status).toBe('buffering');
    m.setBuffering(false);
    expect(m.getState().status).toBe('playing');
    m.reportDuration(123_000);
    m.reportPosition(5000);
    expect(m.getState()).toMatchObject({ durationMs: 123_000, positionMs: 5000 });
    m.reportError();
    expect(m.getState().status).toBe('error');
    m.play();
    expect(m.getState().status).toBe('playing');
  });
});

describe('navigation without shuffle', () => {
  it('moves through the queue and ends when repeat is off', () => {
    const m = loaded('a', 'b');
    m.play();
    m.next();
    expect(m.getState().currentEntryId).toBe('b');
    m.next();
    expect(m.getState()).toMatchObject({ status: 'ended', currentEntryId: 'b' });
  });

  it('wraps around with repeat queue', () => {
    const m = loaded('a', 'b');
    m.setRepeat('queue');
    m.play();
    m.next();
    m.next();
    expect(m.getState()).toMatchObject({ currentEntryId: 'a', status: 'playing', positionMs: 0 });
  });

  it('restarts the same entry on natural end with repeat track but advances on manual next', () => {
    const m = loaded('a', 'b');
    m.setRepeat('track');
    m.play();
    m.reportPosition(199_000);
    m.trackEnded();
    expect(m.getState()).toMatchObject({ currentEntryId: 'a', positionMs: 0, status: 'playing' });
    m.next();
    expect(m.getState().currentEntryId).toBe('b');
  });

  it('previous restarts after three seconds and goes back otherwise', () => {
    const m = loaded('a', 'b');
    m.play();
    m.next();
    m.reportPosition(10_000);
    m.previous();
    expect(m.getState()).toMatchObject({ currentEntryId: 'b', positionMs: 0 });
    m.previous();
    expect(m.getState().currentEntryId).toBe('a');
    m.previous();
    expect(m.getState()).toMatchObject({ currentEntryId: 'a', positionMs: 0 });
  });

  it('previous at the start wraps with repeat queue', () => {
    const m = loaded('a', 'b', 'c');
    m.setRepeat('queue');
    m.play();
    m.previous();
    expect(m.getState().currentEntryId).toBe('c');
  });

  it('keeps playing state across next when playing and stays paused when paused', () => {
    const m = loaded('a', 'b', 'c');
    m.next();
    expect(m.getState().status).toBe('paused');
    m.play();
    m.next();
    expect(m.getState().status).toBe('playing');
  });

  it('restarts from the beginning when playing after the queue ended', () => {
    const m = loaded('a', 'b');
    m.play();
    m.next();
    m.next();
    m.play();
    expect(m.getState()).toMatchObject({ currentEntryId: 'a', status: 'playing', positionMs: 0 });
  });
});

describe('queue editing', () => {
  it('adds entries at the end and plays entries next, keeping duplicates', () => {
    const m = loaded('a', 'b', 'c');
    m.addToEnd([entry('x', 'a')]);
    m.playNext([entry('y'), entry('z')]);
    expect(ids(m)).toEqual(['a', 'y', 'z', 'b', 'c', 'x']);
    expect(m.getState().queue.filter((e) => e.track.id === 'a')).toHaveLength(2);
  });

  it('rejects entries whose entry id already exists', () => {
    const m = loaded('a');
    expect(m.addToEnd([entry('a')])).toEqual({
      ok: false,
      error: { kind: 'invalid_input', field: 'entries' },
    });
  });

  it('moves entries', () => {
    const m = loaded('a', 'b', 'c', 'd');
    m.move('d', 1);
    expect(ids(m)).toEqual(['a', 'd', 'b', 'c']);
    m.move('a', 99);
    expect(ids(m)).toEqual(['d', 'b', 'c', 'a']);
    expect(m.move('nope', 0).ok).toBe(false);
  });

  it('removes a non current entry without disturbing playback', () => {
    const m = loaded('a', 'b', 'c');
    m.play();
    m.reportPosition(5000);
    m.remove('c');
    expect(m.getState()).toMatchObject({
      currentEntryId: 'a',
      positionMs: 5000,
      status: 'playing',
    });
    expect(ids(m)).toEqual(['a', 'b']);
  });

  it('advances when the current entry is removed while playing', () => {
    const m = loaded('a', 'b', 'c');
    m.play();
    m.remove('a');
    expect(m.getState()).toMatchObject({ currentEntryId: 'b', status: 'playing', positionMs: 0 });
  });

  it('goes idle when the last entry is removed and when the queue is cleared', () => {
    const m = loaded('a');
    m.play();
    m.remove('a');
    expect(m.getState()).toMatchObject({ currentEntryId: null, status: 'idle', queue: [] });
    const n = loaded('a', 'b');
    n.clear();
    expect(n.getState()).toMatchObject({ currentEntryId: null, status: 'idle', queue: [] });
  });

  it('removing the current entry at the end of the queue ends playback', () => {
    const m = loaded('a', 'b');
    m.play();
    m.next();
    m.remove('b');
    expect(m.getState().currentEntryId).toBe('a');
    expect(m.getState().status).toBe('ended');
  });

  it('replaces the queue keeping position when the current entry survives', () => {
    const m = loaded('a', 'b', 'c');
    m.play();
    m.reportPosition(42_000);
    m.replaceQueue(entries('c', 'a', 'x'), 'a');
    expect(m.getState()).toMatchObject({
      currentEntryId: 'a',
      positionMs: 42_000,
      status: 'playing',
    });
    expect(ids(m)).toEqual(['c', 'a', 'x']);
  });

  it('resets position when replacing with another current entry', () => {
    const m = loaded('a', 'b');
    m.reportPosition(42_000);
    m.replaceQueue(entries('x', 'y'), 'y');
    expect(m.getState()).toMatchObject({ currentEntryId: 'y', positionMs: 0 });
  });
});

describe('shuffle', () => {
  it('plays every entry exactly once per cycle and keeps the current one first', () => {
    const m = loaded('a', 'b', 'c', 'd', 'e');
    m.next();
    m.setShuffle(true);
    const played = [m.getState().currentEntryId];
    m.play();
    for (let i = 0; i < 4; i += 1) {
      m.next();
      played.push(m.getState().currentEntryId);
    }
    expect(played[0]).toBe('b');
    expect(new Set(played).size).toBe(5);
    m.next();
    expect(m.getState().status).toBe('ended');
  });

  it('is reproducible for a given seed and differs between seeds', () => {
    const order = (seed: number): string[] => {
      const m = new PlaybackMachine({ seed });
      m.load(entries(...'abcdefghij'.split('')), 'a', 0);
      m.setShuffle(true);
      return [...m.getOrder()];
    };
    expect(order(1)).toEqual(order(1));
    expect(order(1)).not.toEqual(order(2));
  });

  it('starts a new cycle with repeat queue without immediately repeating the last track', () => {
    const m = loaded('a', 'b', 'c');
    m.setShuffle(true);
    m.setRepeat('queue');
    m.play();
    const first = [m.getState().currentEntryId];
    m.next();
    first.push(m.getState().currentEntryId);
    m.next();
    first.push(m.getState().currentEntryId);
    const last = m.getState().currentEntryId;
    m.next();
    expect(m.getState().currentEntryId).not.toBe(last);
    expect(new Set(first).size).toBe(3);
  });

  it('turning shuffle off restores queue order after the current entry', () => {
    const m = loaded('a', 'b', 'c', 'd');
    m.setShuffle(true);
    m.setShuffle(false);
    expect([...m.getOrder()]).toEqual(['a', 'b', 'c', 'd']);
    m.next();
    expect(m.getState().currentEntryId).toBe('b');
  });

  it('inserts added entries into the upcoming part of a shuffled order', () => {
    const m = loaded('a', 'b', 'c');
    m.setShuffle(true);
    m.next();
    m.addToEnd([entry('x')]);
    const order = [...m.getOrder()];
    expect(order).toHaveLength(4);
    expect(order.indexOf('x')).toBeGreaterThan(order.indexOf(m.getState().currentEntryId ?? ''));
  });

  it('keeps the queue order list untouched by shuffling', () => {
    const m = loaded('a', 'b', 'c', 'd');
    m.setShuffle(true);
    expect(ids(m)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('invariants (property)', () => {
  type Op =
    | {
        t:
          | 'next'
          | 'previous'
          | 'play'
          | 'pause'
          | 'shuffleOn'
          | 'shuffleOff'
          | 'repeatOff'
          | 'repeatQueue'
          | 'repeatTrack'
          | 'ended';
      }
    | { t: 'add'; n: number }
    | { t: 'playNext'; n: number }
    | { t: 'remove'; i: number }
    | { t: 'move'; i: number; to: number };

  const opArb: fc.Arbitrary<Op> = fc.oneof(
    fc.constantFrom<Op>(
      { t: 'next' },
      { t: 'previous' },
      { t: 'play' },
      { t: 'pause' },
      { t: 'shuffleOn' },
      { t: 'shuffleOff' },
      { t: 'repeatOff' },
      { t: 'repeatQueue' },
      { t: 'repeatTrack' },
      { t: 'ended' },
    ),
    fc.record({ t: fc.constant('add' as const), n: fc.integer({ min: 1, max: 3 }) }),
    fc.record({ t: fc.constant('playNext' as const), n: fc.integer({ min: 1, max: 3 }) }),
    fc.record({ t: fc.constant('remove' as const), i: fc.integer({ min: 0, max: 20 }) }),
    fc.record({
      t: fc.constant('move' as const),
      i: fc.integer({ min: 0, max: 20 }),
      to: fc.integer({ min: 0, max: 20 }),
    }),
  );

  it('keeps order a permutation of the queue, the current entry valid and revisions monotonic', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1000 }),
        fc.array(opArb, { maxLength: 60 }),
        (seed, ops) => {
          const m = new PlaybackMachine({ seed });
          m.load(entries('e0', 'e1', 'e2', 'e3'), 'e0', 0);
          let counter = 10;
          let lastRevision = m.getState().revision;
          for (const op of ops) {
            const queueIds = ids(m);
            switch (op.t) {
              case 'next':
                m.next();
                break;
              case 'previous':
                m.previous();
                break;
              case 'play':
                m.play();
                break;
              case 'pause':
                m.pause();
                break;
              case 'shuffleOn':
                m.setShuffle(true);
                break;
              case 'shuffleOff':
                m.setShuffle(false);
                break;
              case 'repeatOff':
                m.setRepeat('off');
                break;
              case 'repeatQueue':
                m.setRepeat('queue');
                break;
              case 'repeatTrack':
                m.setRepeat('track');
                break;
              case 'ended':
                m.trackEnded();
                break;
              case 'add':
                m.addToEnd(Array.from({ length: op.n }, () => entry(`n${String(counter++)}`)));
                break;
              case 'playNext':
                m.playNext(Array.from({ length: op.n }, () => entry(`n${String(counter++)}`)));
                break;
              case 'remove':
                if (queueIds.length > 0) m.remove(queueIds[op.i % queueIds.length] ?? '');
                break;
              case 'move':
                if (queueIds.length > 0) m.move(queueIds[op.i % queueIds.length] ?? '', op.to);
                break;
            }
            const state = m.getState();
            const order = [...m.getOrder()];
            if ([...order].sort().join() !== ids(m).slice().sort().join()) return false;
            if (state.currentEntryId !== null && !ids(m).includes(state.currentEntryId))
              return false;
            if (
              (state.currentEntryId === null) !==
                (state.queue.length === 0 && state.status === 'idle') &&
              state.queue.length === 0
            )
              return false;
            if (state.revision < lastRevision) return false;
            lastRevision = state.revision;
          }
          return true;
        },
      ),
      { numRuns: 200 },
    );
  });
});
