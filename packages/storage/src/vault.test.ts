import { describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { CredentialVault, type Credentials, type SecureStore } from './index';
import { MemorySecureStore } from './testing';

const scopeA = { serverId: 'https://music.example.test', accountId: 'ana' };
const scopeB = { serverId: 'https://music.example.test', accountId: 'bob' };
const password: Credentials = { kind: 'password', username: 'ana', password: 'p@ss/wörd' };

class BrokenStore implements SecureStore {
  get(): Promise<string | null> {
    return Promise.reject(new Error('keystore locked'));
  }
  set(): Promise<void> {
    return Promise.reject(new Error('keystore locked'));
  }
  remove(): Promise<void> {
    return Promise.reject(new Error('keystore locked'));
  }
}

describe('CredentialVault', () => {
  it('round trips password and api key credentials', async () => {
    const vault = new CredentialVault(new MemorySecureStore());
    await vault.save(scopeA, password);
    expect(await vault.load(scopeA)).toEqual({ ok: true, value: password });
    const key: Credentials = { kind: 'apiKey', username: 'ana', apiKey: 'k-123' };
    await vault.save(scopeB, key);
    expect(await vault.load(scopeB)).toEqual({ ok: true, value: key });
  });

  it('isolates credentials by account scope', async () => {
    const vault = new CredentialVault(new MemorySecureStore());
    await vault.save(scopeA, password);
    expect(await vault.load(scopeB)).toEqual({ ok: true, value: null });
  });

  it('never uses raw ids or secrets in key names', async () => {
    const store = new MemorySecureStore();
    await new CredentialVault(store).save(scopeA, password);
    for (const key of store.keys()) {
      expect(key).not.toContain('ana');
      expect(key).not.toContain('music.example.test');
      expect(key).toMatch(/^muri\.cred\.[0-9a-f]{32}$/);
    }
  });

  it('removes credentials', async () => {
    const vault = new CredentialVault(new MemorySecureStore());
    await vault.save(scopeA, password);
    await vault.remove(scopeA);
    expect(await vault.load(scopeA)).toEqual({ ok: true, value: null });
  });

  it('fails closed when the platform store is unavailable', async () => {
    const vault = new CredentialVault(new BrokenStore());
    expect(await vault.load(scopeA)).toEqual(
      err({ kind: 'storage', detail: 'secure_store_unavailable' }),
    );
    expect(await vault.save(scopeA, password)).toEqual(
      err({ kind: 'storage', detail: 'secure_store_unavailable' }),
    );
    expect(await vault.remove(scopeA)).toEqual(
      err({ kind: 'storage', detail: 'secure_store_unavailable' }),
    );
  });

  it('reports tampered or malformed secrets without echoing them', async () => {
    const store = new MemorySecureStore();
    const vault = new CredentialVault(store);
    await vault.save(scopeA, password);
    const [key] = store.keys();
    await store.set(key ?? '', '{"kind":"password","username":"ana","password":42}');
    const result = await vault.load(scopeA);
    expect(result).toEqual(err({ kind: 'storage', detail: 'invalid_credentials' }));
    expect(JSON.stringify(result)).not.toContain('42');
  });

  it('rejects empty secrets', async () => {
    const vault = new CredentialVault(new MemorySecureStore());
    expect(await vault.save(scopeA, { kind: 'password', username: 'ana', password: '' })).toEqual(
      err({ kind: 'invalid_input', field: 'password' }),
    );
  });
});
