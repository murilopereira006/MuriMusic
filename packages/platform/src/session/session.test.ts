import { describe, expect, it, vi } from 'vitest';
import { err, ok, type AppError, type Result } from '@murimusic/core';
import type { ServerCapabilities } from '@murimusic/opensubsonic';
import { AtomicJsonStore, CredentialVault, type Credentials } from '@murimusic/storage';
import { MemoryFileSystem, MemorySecureStore } from '@murimusic/storage/testing';
import {
  SessionManager,
  type AccountDataCleaner,
  type SessionState,
  type SessionValidator,
} from './session';

const capabilities: ServerCapabilities = {
  server: { type: 'navidrome', version: '0.0.0-fixture', openSubsonic: true },
  username: 'ana',
  extensions: { formPost: [1] },
  features: {
    formPost: true,
    apiKeyAuth: false,
    indexBasedQueue: false,
    transcodeOffset: false,
    songLyrics: false,
    topSongsById: false,
  },
  permissions: { stream: true, download: true, share: false },
};

const password: Credentials = { kind: 'password', username: 'ana', password: 'pw-secret' };

class FakeValidator implements SessionValidator {
  result: Result<{ username: string; capabilities: ServerCapabilities }, AppError> = ok({
    username: 'ana',
    capabilities,
  });
  calls = 0;
  validate(): Promise<Result<{ username: string; capabilities: ServerCapabilities }, AppError>> {
    this.calls += 1;
    return Promise.resolve(this.result);
  }
}

function setup() {
  const fs = new MemoryFileSystem();
  const secure = new MemorySecureStore();
  const store = new AtomicJsonStore(fs, 'session');
  const validator = new FakeValidator();
  const clear = vi.fn(() => Promise.resolve());
  const cleaner: AccountDataCleaner = { clear };
  const manager = new SessionManager({
    store,
    vault: new CredentialVault(secure),
    validator,
    cleaner,
  });
  return { fs, secure, store, validator, clear, manager };
}

const BASE = 'https://music.example.test/navidrome';

describe('SessionManager.login', () => {
  it('persists the profile and credentials only after validation succeeds', async () => {
    const { manager, secure, fs } = setup();
    const res = await manager.login({ baseUrl: BASE, credentials: password });
    expect(res.ok).toBe(true);
    const state = manager.getState();
    expect(state.status).toBe('active');
    expect(secure.keys()).toHaveLength(1);
    expect(fs.paths().length).toBeGreaterThan(0);
  });

  it('never writes secrets to the profile file', async () => {
    const { manager, fs } = setup();
    await manager.login({ baseUrl: BASE, credentials: password });
    for (const path of fs.paths()) {
      const content = (await fs.readText(path)) ?? '';
      expect(content).not.toContain('pw-secret');
    }
  });

  it('persists nothing when validation fails', async () => {
    const { manager, validator, secure, fs } = setup();
    validator.result = err({ kind: 'auth', code: 40 });
    const res = await manager.login({ baseUrl: BASE, credentials: password });
    expect(res).toEqual(err({ kind: 'auth', code: 40 }));
    expect(manager.getState()).toEqual({ status: 'signed_out' });
    expect(secure.keys()).toEqual([]);
    expect(fs.paths()).toEqual([]);
  });

  it('persists no profile when the keystore refuses the credentials', async () => {
    const { manager, fs } = setup();
    const broken = new SessionManager({
      store: new AtomicJsonStore(fs, 'session'),
      vault: new CredentialVault({
        get: () => Promise.reject(new Error('x')),
        set: () => Promise.reject(new Error('x')),
        remove: () => Promise.reject(new Error('x')),
      }),
      validator: new FakeValidator(),
      cleaner: { clear: () => Promise.resolve() },
    });
    const res = await broken.login({ baseUrl: BASE, credentials: password });
    expect(res).toEqual(err({ kind: 'storage', detail: 'secure_store_unavailable' }));
    expect(fs.paths()).toEqual([]);
    expect(manager.getState().status).toBe('signed_out');
  });

  it('rejects invalid base urls before any network call', async () => {
    const { manager, validator } = setup();
    const res = await manager.login({ baseUrl: 'ftp://nope', credentials: password });
    expect(res).toEqual(err({ kind: 'invalid_input', field: 'baseUrl.scheme' }));
    expect(validator.calls).toBe(0);
  });

  it('rejects plain http unless the user explicitly allows it for this login', async () => {
    const { manager, validator } = setup();
    const http = 'http://192.168.1.10:4533';
    const refused = await manager.login({ baseUrl: http, credentials: password });
    expect(refused).toEqual(err({ kind: 'invalid_input', field: 'baseUrl.insecure' }));
    expect(validator.calls).toBe(0);
    const allowed = await manager.login({
      baseUrl: http,
      credentials: password,
      allowInsecureHttp: true,
    });
    expect(allowed.ok).toBe(true);
  });

  it('refuses a second login while a session is active', async () => {
    const { manager } = setup();
    await manager.login({ baseUrl: BASE, credentials: password });
    expect(await manager.login({ baseUrl: BASE, credentials: password })).toEqual(
      err({ kind: 'invalid_input', field: 'session.active' }),
    );
  });

  it('notifies subscribers of state changes', async () => {
    const { manager } = setup();
    const states: SessionState['status'][] = [];
    const off = manager.subscribe((s) => states.push(s.status));
    await manager.login({ baseUrl: BASE, credentials: password });
    off();
    await manager.logout({ keepDownloads: false });
    expect(states).toEqual(['active']);
  });
});

describe('SessionManager.restore', () => {
  it('restores the session offline without contacting the server', async () => {
    const { manager, secure, fs, validator } = setup();
    await manager.login({ baseUrl: BASE, credentials: password });
    const second = new SessionManager({
      store: new AtomicJsonStore(fs, 'session'),
      vault: new CredentialVault(secure),
      validator,
      cleaner: { clear: () => Promise.resolve() },
    });
    const callsBefore = validator.calls;
    await second.restore();
    expect(validator.calls).toBe(callsBefore);
    const state = second.getState();
    expect(state.status === 'active' && state.profile.username).toBe('ana');
  });

  it('keeps working offline when revalidation hits a network error', async () => {
    const { manager, validator } = setup();
    await manager.login({ baseUrl: BASE, credentials: password });
    validator.result = err({ kind: 'network' });
    await manager.revalidate();
    const state = manager.getState();
    expect(state.status === 'active' && state.offline).toBe(true);
  });

  it('refreshes capabilities when revalidation succeeds', async () => {
    const { manager, validator } = setup();
    await manager.login({ baseUrl: BASE, credentials: password });
    validator.result = ok({
      username: 'ana',
      capabilities: {
        ...capabilities,
        permissions: { stream: true, download: false, share: false },
      },
    });
    await manager.revalidate();
    const state = manager.getState();
    expect(state.status === 'active' && state.capabilities.permissions.download).toBe(false);
    expect(state.status === 'active' && state.offline).toBe(false);
  });

  it.each([40, 44])(
    'requires re-authentication when the server rejects credentials (code %i)',
    async (code) => {
      const { manager, validator } = setup();
      await manager.login({ baseUrl: BASE, credentials: password });
      validator.result = err({ kind: 'auth', code });
      await manager.revalidate();
      expect(manager.getState()).toMatchObject({
        status: 'reauth_required',
        reason: { kind: 'auth', code },
      });
    },
  );

  it('drops a profile whose credentials disappeared from the keystore', async () => {
    const { manager, secure, fs, validator } = setup();
    await manager.login({ baseUrl: BASE, credentials: password });
    for (const key of secure.keys()) await secure.remove(key);
    const second = new SessionManager({
      store: new AtomicJsonStore(fs, 'session'),
      vault: new CredentialVault(secure),
      validator,
      cleaner: { clear: () => Promise.resolve() },
    });
    await second.restore();
    expect(second.getState()).toEqual({ status: 'signed_out' });
  });
});

describe('SessionManager.logout', () => {
  it('removes credentials and profile and clears account data', async () => {
    const { manager, secure, clear } = setup();
    await manager.login({ baseUrl: BASE, credentials: password });
    await manager.logout({ keepDownloads: false });
    expect(secure.keys()).toEqual([]);
    expect(manager.getState()).toEqual({ status: 'signed_out' });
    expect(clear).toHaveBeenCalledWith(
      { serverId: BASE, accountId: 'ana' },
      { keepDownloads: false },
    );
    expect(manager.lockedScopes()).toEqual([]);
  });

  it('locks retained downloads until the same account signs in again', async () => {
    const { manager, validator } = setup();
    await manager.login({ baseUrl: BASE, credentials: password });
    await manager.logout({ keepDownloads: true });
    expect(manager.lockedScopes()).toEqual([{ serverId: BASE, accountId: 'ana' }]);

    validator.result = ok({ username: 'bob', capabilities });
    await manager.login({
      baseUrl: BASE,
      credentials: { kind: 'password', username: 'bob', password: 'x' },
    });
    expect(manager.lockedScopes()).toEqual([{ serverId: BASE, accountId: 'ana' }]);
    await manager.logout({ keepDownloads: false });

    validator.result = ok({ username: 'ana', capabilities });
    await manager.login({ baseUrl: BASE, credentials: password });
    expect(manager.lockedScopes()).toEqual([]);
  });

  it('is a no-op when signed out', async () => {
    const { manager, clear } = setup();
    expect(await manager.logout({ keepDownloads: false })).toEqual(ok(undefined));
    expect(clear).not.toHaveBeenCalled();
  });
});
