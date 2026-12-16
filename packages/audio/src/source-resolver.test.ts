import { describe, expect, it } from 'vitest';
import type { Track } from '@murimusic/core';
import { SourceResolver, planFallback, type LocalMediaIndex } from './source-resolver';

const track: Track = { id: 't1', title: 'T', artist: 'A' };

function index(
  entries: Record<string, { kind: 'download' | 'cache'; uri: string }>,
): LocalMediaIndex {
  return { lookup: (id) => Promise.resolve(entries[id] ?? null) };
}
const stream = (id: string): string => `https://x.test/stream?id=${id}`;

describe('SourceResolver', () => {
  it('prefers a complete download, then a complete cache, then the stream', async () => {
    const both = new SourceResolver({
      local: index({ t1: { kind: 'download', uri: 'file:///d/t1' } }),
      streamUrl: stream,
      online: () => true,
    });
    expect(await both.resolve(track)).toEqual({
      ok: true,
      value: { source: { kind: 'file', uri: 'file:///d/t1' }, origin: 'download' },
    });
    const cache = new SourceResolver({
      local: index({ t1: { kind: 'cache', uri: 'file:///c/t1' } }),
      streamUrl: stream,
      online: () => true,
    });
    expect((await cache.resolve(track)).ok && (await cache.resolve(track))).toMatchObject({
      value: { origin: 'cache' },
    });
    const remote = new SourceResolver({ local: index({}), streamUrl: stream, online: () => true });
    expect(await remote.resolve(track)).toEqual({
      ok: true,
      value: { source: { kind: 'remote', uri: stream('t1') }, origin: 'stream' },
    });
  });

  it('fails clearly offline instead of skipping silently', async () => {
    const r = new SourceResolver({ local: index({}), streamUrl: stream, online: () => false });
    expect(await r.resolve(track)).toEqual({ ok: false, error: { kind: 'network' } });
  });

  it('still plays local files offline', async () => {
    const r = new SourceResolver({
      local: index({ t1: { kind: 'download', uri: 'file:///d' } }),
      streamUrl: stream,
      online: () => false,
    });
    expect((await r.resolve(track)).ok).toBe(true);
  });
});

describe('planFallback', () => {
  it('switches to the local file at the same offset when streaming fails', () => {
    expect(
      planFallback({
        origin: 'stream',
        positionMs: 42_000,
        local: { kind: 'cache', uri: 'file:///c' },
      }),
    ).toEqual({
      action: 'switch_to_local',
      uri: 'file:///c',
      positionMs: 42_000,
    });
  });

  it('pauses with an error and a resume point when nothing local exists', () => {
    expect(planFallback({ origin: 'stream', positionMs: 9000, local: null })).toEqual({
      action: 'pause_with_error',
      positionMs: 9000,
    });
  });

  it('never switches when the failing source is already local', () => {
    expect(
      planFallback({ origin: 'download', positionMs: 1, local: { kind: 'download', uri: 'x' } }),
    ).toEqual({ action: 'pause_with_error', positionMs: 1 });
  });
});
