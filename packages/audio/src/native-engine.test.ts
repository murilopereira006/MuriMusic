import type { PlaybackState, QueueEntry } from '@murimusic/core';
import { describe, expect, it } from 'vitest';
import { NativeAudioEngine, type NativeBridge } from './native-engine';

const entry = (id: string): QueueEntry => ({
  entryId: id,
  track: { id: `t-${id}`, title: id, artist: 'x', durationMs: 1000 },
});

const state = (revision: number, over: Partial<PlaybackState> = {}): PlaybackState => ({
  queue: [],
  currentEntryId: null,
  positionMs: 0,
  durationMs: null,
  status: 'idle',
  shuffle: false,
  repeat: 'off',
  revision,
  ...over,
});

/** Test double for the native side: records commands and lets the test push events. */
function bridge(reply: PlaybackState = state(1)) {
  const calls: { command: string; args: Record<string, unknown> | undefined }[] = [];
  let push: ((s: PlaybackState) => void) | null = null;
  let unlistened = 0;
  const b: NativeBridge = {
    invoke: <T>(command: string, args?: Record<string, unknown>) => {
      calls.push({ command, args });
      return Promise.resolve(reply as T);
    },
    listen: (handler) => {
      push = handler;
      return Promise.resolve(() => {
        unlistened += 1;
      });
    },
  };
  return { b, calls, emit: (s: PlaybackState) => push?.(s), unlistened: () => unlistened };
}

const resolve = (entries: readonly QueueEntry[]) =>
  Promise.resolve(
    Object.fromEntries(
      entries.map((e) => [e.entryId, `https://music.example.test/stream/${e.track.id}`]),
    ),
  );

describe('NativeAudioEngine', () => {
  it('resolves a source for every entry and sends it with load', async () => {
    const f = bridge();
    const engine = new NativeAudioEngine(f.b, resolve);
    await engine.load([entry('a'), entry('b')], 'a', 500);
    expect(f.calls).toEqual([
      {
        command: 'audio_load',
        args: {
          entries: [entry('a'), entry('b')],
          startEntryId: 'a',
          positionMs: 500,
          sources: {
            a: 'https://music.example.test/stream/t-a',
            b: 'https://music.example.test/stream/t-b',
          },
        },
      },
    ]);
  });

  it('maps simple commands to their native counterparts', async () => {
    const f = bridge();
    const engine = new NativeAudioEngine(f.b, resolve);
    await engine.play();
    await engine.pause();
    await engine.stop();
    await engine.seek(1234);
    await engine.next();
    await engine.previous();
    await engine.setShuffle(true);
    await engine.setRepeat('queue');
    await engine.moveEntry('a', 2);
    await engine.removeEntry('a');
    await engine.clear();
    expect(f.calls.map((c) => [c.command, c.args])).toEqual([
      ['audio_play', undefined],
      ['audio_pause', undefined],
      ['audio_stop', undefined],
      ['audio_seek', { positionMs: 1234 }],
      ['audio_next', undefined],
      ['audio_previous', undefined],
      ['audio_set_shuffle', { enabled: true }],
      ['audio_set_repeat', { mode: 'queue' }],
      ['audio_move_entry', { entryId: 'a', toIndex: 2 }],
      ['audio_remove_entry', { entryId: 'a' }],
      ['audio_clear', undefined],
    ]);
  });

  it('resolves sources for queue edits too', async () => {
    const f = bridge();
    const engine = new NativeAudioEngine(f.b, resolve);
    await engine.replaceQueue([entry('a')], 'a');
    await engine.addToEnd([entry('b')]);
    await engine.playNext([entry('c')]);
    expect(f.calls.map((c) => c.command)).toEqual([
      'audio_replace_queue',
      'audio_add_to_end',
      'audio_play_next',
    ]);
    expect(f.calls[2]?.args).toMatchObject({
      sources: { c: 'https://music.example.test/stream/t-c' },
    });
  });

  it('refuses to load when a source cannot be resolved, instead of playing nothing', async () => {
    const f = bridge();
    const engine = new NativeAudioEngine(f.b, () => Promise.reject(new Error('offline')));
    await expect(engine.load([entry('a')], 'a', 0)).rejects.toThrow('offline');
    expect(f.calls).toEqual([]);
  });

  it('pushes native state events to listeners and ignores stale revisions', async () => {
    const f = bridge();
    const engine = new NativeAudioEngine(f.b, resolve);
    const seen: number[] = [];
    engine.subscribe((s) => seen.push(s.revision));
    await engine.start();
    f.emit(state(5));
    f.emit(state(4)); // arrives late
    f.emit(state(6));
    expect(seen).toEqual([5, 6]);
  });

  it('returns the native state from getState and stops listening on dispose', async () => {
    const f = bridge(state(9, { status: 'paused' }));
    const engine = new NativeAudioEngine(f.b, resolve);
    await engine.start();
    expect((await engine.getState()).revision).toBe(9);
    expect(f.calls.at(-1)?.command).toBe('audio_get_state');
    await engine.dispose();
    expect(f.unlistened()).toBe(1);
  });

  it('unsubscribe removes a single listener', async () => {
    const f = bridge();
    const engine = new NativeAudioEngine(f.b, resolve);
    await engine.start();
    const seen: number[] = [];
    const off = engine.subscribe((s) => seen.push(s.revision));
    off();
    f.emit(state(2));
    expect(seen).toEqual([]);
  });
});
