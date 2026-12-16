import { err, ok, type AppError, type Result } from '@murimusic/core';
import type { ServerCapabilities } from '@murimusic/opensubsonic';
import { SessionManager, type SessionValidator } from '@murimusic/platform';
import { AtomicJsonStore, CredentialVault } from '@murimusic/storage';
import { MemoryFileSystem, MemorySecureStore } from '@murimusic/storage/testing';
import { describe, expect, it, vi } from 'vitest';
import { createSessionPort } from './session-adapter';

const capabilities: ServerCapabilities = {
  server: { type: 'navidrome', version: '0.0.0-fixture', openSubsonic: true },
  username: 'ana',
  extensions: {},
  features: {
    formPost: false,
    apiKeyAuth: false,
    indexBasedQueue: false,
    transcodeOffset: false,
    songLyrics: false,
    topSongsById: false,
  },
  permissions: { stream: true, download: true, share: false },
};

function setup(
  result: Result<{ username: string; capabilities: ServerCapabilities }, AppError> = ok({
    username: 'ana',
    capabilities,
  }),
) {
  const validate = vi.fn(() => Promise.resolve(result));
  const validator: SessionValidator = { validate };
  const clear = vi.fn(() => Promise.resolve());
  const manager = new SessionManager({
    store: new AtomicJsonStore(new MemoryFileSystem(), 's'),
    vault: new CredentialVault(new MemorySecureStore()),
    validator,
    cleaner: { clear },
  });
  return { manager, port: createSessionPort(manager), validate, clear };
}

describe('createSessionPort', () => {
  it('starts signed out', () => {
    expect(setup().port.getView()).toEqual({ status: 'signed_out' });
  });

  it('logs in with a password and exposes the active view with permissions', async () => {
    const { port, validate } = setup();
    const result = await port.login({
      serverUrl: 'https://music.example.test/navidrome',
      auth: { kind: 'password', username: 'ana', password: 'pw' },
      allowInsecureHttp: false,
    });
    expect(result.ok).toBe(true);
    expect(validate).toHaveBeenCalledWith(
      expect.objectContaining({
        credentials: { kind: 'password', username: 'ana', password: 'pw' },
      }),
    );
    expect(port.getView()).toEqual({
      status: 'active',
      username: 'ana',
      serverUrl: 'https://music.example.test/navidrome',
      offline: false,
      permissions: { download: true, share: false },
    });
  });

  it('maps API key logins to API key credentials', async () => {
    const { port, validate } = setup();
    await port.login({
      serverUrl: 'https://s.test',
      auth: { kind: 'apiKey', apiKey: 'k' },
      allowInsecureHttp: false,
    });
    expect(validate).toHaveBeenCalledWith(
      expect.objectContaining({ credentials: { kind: 'apiKey', apiKey: 'k' } }),
    );
  });

  it('returns the typed error and stays signed out on failure', async () => {
    const { port } = setup(err({ kind: 'auth', code: 40 }));
    const result = await port.login({
      serverUrl: 'https://s.test',
      auth: { kind: 'password', username: 'a', password: 'b' },
      allowInsecureHttp: false,
    });
    expect(result).toEqual(err({ kind: 'auth', code: 40 }));
    expect(port.getView().status).toBe('signed_out');
  });

  it('returns a stable snapshot until the state changes (safe for useSyncExternalStore)', async () => {
    const { port } = setup();
    expect(port.getView()).toBe(port.getView());
    const listener = vi.fn();
    port.subscribe(listener);
    await port.login({
      serverUrl: 'https://s.test',
      auth: { kind: 'apiKey', apiKey: 'k' },
      allowInsecureHttp: false,
    });
    expect(listener).toHaveBeenCalled();
    expect(port.getView()).toBe(port.getView());
  });

  it('signs out, forwarding the keep downloads choice', async () => {
    const { port, clear } = setup();
    await port.login({
      serverUrl: 'https://s.test',
      auth: { kind: 'apiKey', apiKey: 'k' },
      allowInsecureHttp: false,
    });
    await port.logout({ keepDownloads: true });
    expect(port.getView()).toEqual({ status: 'signed_out' });
    expect(clear).toHaveBeenCalledWith(expect.anything(), { keepDownloads: true });
  });
});
