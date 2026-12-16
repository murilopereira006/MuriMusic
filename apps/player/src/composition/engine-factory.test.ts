import { MachineAudioEngine } from '@murimusic/audio/testing';
import { NativeAudioEngine, type NativeBridge } from '@murimusic/audio';
import type { QueueEntry } from '@murimusic/core';
import { describe, expect, it } from 'vitest';
import { createAudioEngine, createSourceResolver } from './engine-factory';

const entry = (id: string): QueueEntry => ({
  entryId: `e-${id}`,
  track: { id, title: id, artist: 'x' },
});

const bridge: NativeBridge = {
  invoke: <T>() => Promise.resolve({} as T),
  listen: () => Promise.resolve(() => undefined),
};

describe('createSourceResolver', () => {
  it('maps each entry to an authenticated stream URL while online', async () => {
    const resolve = createSourceResolver({
      streamUrl: (id) => `https://music.example.test/rest/stream.view?id=${id}&t=ephemeral`,
      online: () => true,
    });
    expect(await resolve([entry('1'), entry('2')])).toEqual({
      'e-1': 'https://music.example.test/rest/stream.view?id=1&t=ephemeral',
      'e-2': 'https://music.example.test/rest/stream.view?id=2&t=ephemeral',
    });
  });

  it('fails loudly when offline and nothing local exists, so playback never silently skips', async () => {
    const resolve = createSourceResolver({ streamUrl: () => 'x', online: () => false });
    await expect(resolve([entry('1')])).rejects.toThrow('network');
  });

  it('prefers a complete local file over streaming', async () => {
    const resolve = createSourceResolver({
      streamUrl: () => 'https://remote',
      online: () => true,
      local: {
        lookup: (id) =>
          Promise.resolve(id === '1' ? { kind: 'download', uri: '/media/1.mp3' } : null),
      },
    });
    expect(await resolve([entry('1'), entry('2')])).toEqual({
      'e-1': '/media/1.mp3',
      'e-2': 'https://remote',
    });
  });
});

describe('createAudioEngine', () => {
  const resolver = { streamUrl: () => 'x', online: () => true };

  it('uses the simulated engine only on the plain web harness', () => {
    expect(createAudioEngine({ platform: 'web', resolver })).toBeInstanceOf(MachineAudioEngine);
  });

  it('uses the native engine on Tauri when the bridge is available', () => {
    expect(createAudioEngine({ platform: 'tauri', bridge, resolver })).toBeInstanceOf(
      NativeAudioEngine,
    );
  });

  it('uses the native engine on Capacitor (Android/iOS) when the plugin bridge is available', () => {
    expect(createAudioEngine({ platform: 'capacitor', bridge, resolver })).toBeInstanceOf(
      NativeAudioEngine,
    );
  });

  it('never uses a bridge on the plain web harness', () => {
    expect(createAudioEngine({ platform: 'web', bridge, resolver })).toBeInstanceOf(
      MachineAudioEngine,
    );
  });

  it('falls back to the harness engine on Tauri without a bridge (never a half-wired native engine)', () => {
    expect(createAudioEngine({ platform: 'tauri', resolver })).toBeInstanceOf(MachineAudioEngine);
  });
});
