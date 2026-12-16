import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  QUALITY_BITRATE_KBPS,
  err,
  isRetryable,
  mapResult,
  msToSeconds,
  ok,
  qualityBitrate,
  scopeKey,
  secondsToMs,
  toAppError,
  unwrapOr,
  type AppError,
} from './index';

describe('time units', () => {
  it('converts seconds to integer milliseconds', () => {
    expect(secondsToMs(1.2345)).toBe(1235);
    expect(secondsToMs(0)).toBe(0);
  });

  it('never produces negative or non-finite durations', () => {
    expect(secondsToMs(-5)).toBe(0);
    expect(secondsToMs(Number.NaN)).toBe(0);
    expect(secondsToMs(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('round trips whole milliseconds', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 9 }),
        (ms) => secondsToMs(msToSeconds(ms)) === ms,
      ),
    );
  });
});

describe('result', () => {
  it('maps successful values and keeps failures untouched', () => {
    expect(mapResult(ok(2), (n) => n * 2)).toEqual(ok(4));
    const failure = err<AppError>({ kind: 'cancelled' });
    expect(mapResult(failure, () => 1)).toBe(failure);
  });

  it('unwraps with a fallback', () => {
    expect(unwrapOr(ok('a'), 'b')).toBe('a');
    expect(unwrapOr(err({ kind: 'cancelled' }), 'b')).toBe('b');
  });

  it('obeys the functor identity law', () => {
    fc.assert(fc.property(fc.anything(), (v) => mapResult(ok(v), (x) => x).ok));
  });
});

describe('account scope', () => {
  it('derives distinct keys for distinct scopes', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), fc.string(), fc.string(), (s1, a1, s2, a2) => {
        const same = s1 === s2 && a1 === a2;
        const k1 = scopeKey({ serverId: s1, accountId: a1 });
        const k2 = scopeKey({ serverId: s2, accountId: a2 });
        return same === (k1 === k2);
      }),
    );
  });

  it('is not fooled by delimiter characters', () => {
    expect(scopeKey({ serverId: 'a|b', accountId: 'c' })).not.toBe(
      scopeKey({ serverId: 'a', accountId: 'b|c' }),
    );
  });
});

describe('quality policy', () => {
  it('exposes exactly the three download qualities', () => {
    expect(QUALITY_BITRATE_KBPS).toEqual({ economical: 96, normal: 128, high: 256 });
    expect(qualityBitrate('normal')).toBe(128);
  });
});

describe('typed errors', () => {
  it('classifies retryable errors', () => {
    expect(isRetryable({ kind: 'network' })).toBe(true);
    expect(isRetryable({ kind: 'timeout' })).toBe(true);
    expect(isRetryable({ kind: 'rate_limited', retryAfterMs: 1000 })).toBe(true);
    expect(isRetryable({ kind: 'server', status: 503 })).toBe(true);
    expect(isRetryable({ kind: 'auth', code: 40 })).toBe(false);
    expect(isRetryable({ kind: 'cancelled' })).toBe(false);
    expect(isRetryable({ kind: 'tls' })).toBe(false);
  });

  it('normalizes unknown thrown values without leaking them', () => {
    const e = toAppError(new Error('secret token abc'));
    expect(e.kind).toBe('unknown');
    expect(JSON.stringify(e)).not.toContain('secret');
  });

  it('recognizes abort errors as cancellation', () => {
    expect(toAppError(new DOMException('aborted', 'AbortError'))).toEqual({ kind: 'cancelled' });
  });
});
