import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ScrobbleSession, scrobbleThresholdMs } from './scrobble-session';

describe('scrobbleThresholdMs', () => {
  it('is half the duration, capped at four minutes', () => {
    expect(scrobbleThresholdMs(100_000)).toBe(50_000);
    expect(scrobbleThresholdMs(600_000)).toBe(240_000);
    expect(scrobbleThresholdMs(480_000)).toBe(240_000);
  });

  it('keeps short tracks eligible', () => {
    expect(scrobbleThresholdMs(10_000)).toBe(5000);
    expect(scrobbleThresholdMs(1)).toBe(1);
  });

  it('uses four minutes when the duration is unknown', () => {
    expect(scrobbleThresholdMs(undefined)).toBe(240_000);
    expect(scrobbleThresholdMs(0)).toBe(240_000);
  });
});

describe('ScrobbleSession', () => {
  const T0 = 1_700_000_000_000;

  it('announces now playing on the first play only', () => {
    const s = new ScrobbleSession({ trackId: 't', durationMs: 100_000 });
    expect(s.play(T0).nowPlaying).toBe(true);
    s.pause(T0 + 1000);
    expect(s.play(T0 + 2000).nowPlaying).toBe(false);
  });

  it('submits once when listened time reaches the threshold, stamped with the original start', () => {
    const s = new ScrobbleSession({ trackId: 't', durationMs: 100_000 });
    s.play(T0);
    expect(s.tick(T0 + 49_999).submit).toBeUndefined();
    expect(s.tick(T0 + 50_000).submit).toEqual({ trackId: 't', listenedAtMs: T0 });
    expect(s.tick(T0 + 90_000).submit).toBeUndefined();
  });

  it('does not count paused time', () => {
    const s = new ScrobbleSession({ trackId: 't', durationMs: 100_000 });
    s.play(T0);
    s.pause(T0 + 30_000);
    expect(s.tick(T0 + 600_000).submit).toBeUndefined();
    s.play(T0 + 600_000);
    expect(s.tick(T0 + 619_999).submit).toBeUndefined();
    expect(s.tick(T0 + 620_000).submit).toBeDefined();
  });

  it('does not count seeking: only elapsed playing time matters', () => {
    const s = new ScrobbleSession({ trackId: 't', durationMs: 100_000 });
    s.play(T0);
    s.seek();
    s.seek();
    expect(s.tick(T0 + 10_000).submit).toBeUndefined();
  });

  it('survives source switches without duplicating', () => {
    const s = new ScrobbleSession({ trackId: 't', durationMs: 20_000 });
    s.play(T0);
    s.pause(T0 + 4000); // network lost, switching source
    s.play(T0 + 4500);
    const first = s.tick(T0 + 10_500);
    expect(first.submit).toBeDefined();
    s.pause(T0 + 11_000);
    expect(s.play(T0 + 12_000).submit).toBeUndefined();
  });

  it('submits at most once for any sequence of play, pause and tick (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 600_000 }),
        fc.array(
          fc.tuple(
            fc.constantFrom('play', 'pause', 'tick', 'seek'),
            fc.integer({ min: 0, max: 100_000 }),
          ),
          { maxLength: 60 },
        ),
        (duration, steps) => {
          const s = new ScrobbleSession({ trackId: 't', durationMs: duration });
          let now = T0;
          let submits = 0;
          for (const [op, delta] of steps) {
            now += delta;
            const result =
              op === 'play'
                ? s.play(now)
                : op === 'pause'
                  ? s.pause(now)
                  : op === 'tick'
                    ? s.tick(now)
                    : (s.seek(), {});
            if ('submit' in result && result.submit !== undefined) submits += 1;
          }
          return submits <= 1;
        },
      ),
    );
  });

  it('never submits without having played', () => {
    const s = new ScrobbleSession({ trackId: 't', durationMs: 1000 });
    expect(s.tick(T0 + 1_000_000).submit).toBeUndefined();
  });
});
