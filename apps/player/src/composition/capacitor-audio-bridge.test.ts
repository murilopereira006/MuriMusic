import type { PlaybackState } from '@murimusic/core';
import { describe, expect, it } from 'vitest';
import { capacitorAudioBridge, type MuriAudioPlugin } from './capacitor-audio-bridge';

const state = (revision: number): PlaybackState => ({
  queue: [],
  currentEntryId: null,
  positionMs: 0,
  durationMs: null,
  status: 'idle',
  shuffle: false,
  repeat: 'off',
  revision,
});

function fakePlugin() {
  const calls: { method: string; args: unknown }[] = [];
  let push: ((s: PlaybackState) => void) | null = null;
  let removed = 0;
  const plugin: MuriAudioPlugin = {
    call: (method, args) => {
      calls.push({ method, args });
      return Promise.resolve(state(3));
    },
    addStateListener: (handler) => {
      push = handler;
      return Promise.resolve({
        remove: () => {
          removed += 1;
          return Promise.resolve();
        },
      });
    },
  };
  return { plugin, calls, emit: (s: PlaybackState) => push?.(s), removed: () => removed };
}

describe('capacitorAudioBridge', () => {
  it('maps audio_* command names to plugin methods and forwards the arguments', async () => {
    const f = fakePlugin();
    const bridge = capacitorAudioBridge(f.plugin);
    const result = await bridge.invoke<PlaybackState>('audio_set_repeat', { mode: 'queue' });
    await bridge.invoke('audio_get_state');
    expect(result.revision).toBe(3);
    expect(f.calls).toEqual([
      { method: 'setRepeat', args: { mode: 'queue' } },
      { method: 'getState', args: undefined },
    ]);
  });

  it('rejects commands that are not audio commands', async () => {
    const bridge = capacitorAudioBridge(fakePlugin().plugin);
    await expect(bridge.invoke('secure_get', { key: 'k' })).rejects.toThrow('unsupported');
  });

  it('forwards native state events and unsubscribes', async () => {
    const f = fakePlugin();
    const bridge = capacitorAudioBridge(f.plugin);
    const seen: number[] = [];
    const off = await bridge.listen((s) => seen.push(s.revision));
    f.emit(state(7));
    off();
    expect(seen).toEqual([7]);
    expect(f.removed()).toBe(1);
  });
});
