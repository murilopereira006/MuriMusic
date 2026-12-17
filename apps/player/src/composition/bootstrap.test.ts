import type { StorageLike } from '@murimusic/platform';
import { ok } from '@murimusic/core';
import { describe, expect, it, vi } from 'vitest';
import { bootstrap, detectPlatform, type RuntimeEnvironment } from './bootstrap';

function fakeStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

function env(overrides: Partial<RuntimeEnvironment> = {}): RuntimeEnvironment {
  return {
    platform: 'web',
    storage: fakeStorage(),
    languages: ['pt-BR'],
    prefersDark: () => true,
    root: { lang: '', dataset: {}, style: { colorScheme: '' } },
    ...overrides,
  };
}

describe('bootstrap', () => {
  it('starts signed out with the detected language and the system theme applied', async () => {
    const environment = env();
    const app = await bootstrap(environment);
    expect(app.services.session.getView()).toEqual({ status: 'signed_out' });
    expect(environment.root.lang).toBe('pt-BR');
    expect(environment.root.dataset['theme']).toBe('dark');
    expect(app.i18n.language).toBe('pt-BR');
  });

  it('honors the stored language and theme over detection', async () => {
    const environment = env({
      storage: fakeStorage({ 'muri.theme': 'light', 'muri.language': 'en' }),
    });
    const app = await bootstrap(environment);
    expect(environment.root.dataset['theme']).toBe('light');
    expect(environment.root.lang).toBe('en');
    expect(app.i18n.language).toBe('en');
  });

  it('changing the language in settings updates i18n and the document language', async () => {
    const environment = env();
    const app = await bootstrap(environment);
    app.services.preferences.setLanguage('en');
    expect(environment.root.lang).toBe('en');
    await Promise.resolve();
    expect(app.i18n.language).toBe('en');
  });

  it('never writes credentials to the persistent storage on the web harness', async () => {
    const storage = fakeStorage();
    const body = JSON.stringify({
      'subsonic-response': {
        status: 'ok',
        version: '1.16.1',
        type: 'navidrome',
        openSubsonic: true,
      },
    });
    const transport = { send: () => Promise.resolve(ok({ status: 200, headers: {}, body })) };
    const app = await bootstrap(env({ storage, transport }));
    const login = await app.session.login({
      baseUrl: 'https://music.example.test',
      credentials: { kind: 'password', username: 'ana', password: 'super-secret-pw' },
    });
    expect(login.ok).toBe(true);
    const dump: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key !== null) dump.push(`${key}=${storage.getItem(key) ?? ''}`);
    }
    expect(dump.join('\n')).not.toContain('super-secret-pw');
  });
});

describe('detectPlatform', () => {
  it('detects tauri and falls back to web', () => {
    expect(detectPlatform(true)).toBe('tauri');
    expect(detectPlatform(false)).toBe('web');
  });
});

it('opens sign-in without resolving a saved queue before the desktop account is ready', async () => {
  const storage = fakeStorage({
    'muri:player/player-state.json': JSON.stringify({
      version: 1,
      data: {
        queue: [{ entryId: 'one', track: { id: 't1', title: 'Track', artist: 'Test' } }],
        currentEntryId: 'one',
        positionMs: 45,
        shuffle: false,
        repeat: 'off',
      },
    }),
  });
  const app = await bootstrap(
    env({
      platform: 'tauri',
      storage,
      tauriAudio: {
        listen: () => Promise.resolve(() => undefined),
        invoke: () => Promise.reject(new Error('unexpected native call before sign-in')),
      },
    }),
  );
  expect(app.services.session.getView().status).toBe('signed_out');
  expect(app.services.player.getView().queue).toEqual([]);
});

it('restores a paused queue only inside the matching account', async () => {
  const storage = fakeStorage();
  const body = JSON.stringify({
    'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', openSubsonic: true },
  });
  const transport = { send: () => Promise.resolve(ok({ status: 200, headers: {}, body })) };
  const login = async (username: string) => {
    const app = await bootstrap(env({ storage, transport }));
    const result = await app.session.login({
      baseUrl: 'https://music.example.test',
      credentials: { kind: 'password', username, password: 'fixture' },
    });
    expect(result.ok).toBe(true);
    return app.services.player;
  };
  const player = await login('ana');
  await player.playTracks([{ id: 't', artist: 'Artist', title: 'Title' }], 0);
  await player.toggle();
  const other = await login('bia');
  expect(other.getView().queue).toHaveLength(0);
  const resumed = await login('ana');
  await vi.waitFor(() => {
    expect(resumed.getView().queue).toHaveLength(1);
  });
  expect(resumed.getView().status).toBe('paused');
});
