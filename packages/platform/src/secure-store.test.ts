import { describe, expect, it } from 'vitest';
import { BridgeSecureStore, tauriSecureStoreBridge, type SecureStoreBridge } from './secure-store';

function fakeBridge(): SecureStoreBridge & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: ({ key }) => Promise.resolve({ value: data.get(key) ?? null }),
    set: ({ key, value }) => {
      data.set(key, value);
      return Promise.resolve();
    },
    remove: ({ key }) => {
      data.delete(key);
      return Promise.resolve();
    },
  };
}

describe('BridgeSecureStore', () => {
  it('delegates get, set and remove to the native bridge', async () => {
    const bridge = fakeBridge();
    const store = new BridgeSecureStore(bridge);
    await store.set('k', 'v');
    expect(bridge.data.get('k')).toBe('v');
    expect(await store.get('k')).toBe('v');
    await store.remove('k');
    expect(await store.get('k')).toBeNull();
  });

  it('propagates native failures so the vault can fail closed', async () => {
    const store = new BridgeSecureStore({
      get: () => Promise.reject(new Error('locked')),
      set: () => Promise.reject(new Error('locked')),
      remove: () => Promise.reject(new Error('locked')),
    });
    await expect(store.get('k')).rejects.toThrow('locked');
  });

  it('rejects empty keys before reaching the bridge', async () => {
    const store = new BridgeSecureStore(fakeBridge());
    await expect(store.set('', 'v')).rejects.toThrow(/key/);
  });
});

describe('tauriSecureStoreBridge', () => {
  it('maps the bridge to explicit tauri commands', async () => {
    const calls: [string, unknown][] = [];
    const invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
      calls.push([command, args]);
      return Promise.resolve((command === 'secure_get' ? 'secret' : null) as T);
    };
    const bridge = tauriSecureStoreBridge(invoke);
    expect(await bridge.get({ key: 'a' })).toEqual({ value: 'secret' });
    await bridge.set({ key: 'a', value: 'b' });
    await bridge.remove({ key: 'a' });
    expect(calls).toEqual([
      ['secure_get', { key: 'a' }],
      ['secure_set', { key: 'a', value: 'b' }],
      ['secure_remove', { key: 'a' }],
    ]);
  });
});
