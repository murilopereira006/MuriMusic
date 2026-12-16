import type { SecureStore } from '@murimusic/storage';

/** Contract implemented natively by the Capacitor plugin `MuriSecureStore` and the Tauri commands. */
export interface SecureStoreBridge {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

export class BridgeSecureStore implements SecureStore {
  constructor(private readonly bridge: SecureStoreBridge) {}

  async get(key: string): Promise<string | null> {
    assertKey(key);
    return (await this.bridge.get({ key })).value;
  }

  async set(key: string, value: string): Promise<void> {
    assertKey(key);
    await this.bridge.set({ key, value });
  }

  async remove(key: string): Promise<void> {
    assertKey(key);
    await this.bridge.remove({ key });
  }
}

function assertKey(key: string): void {
  if (key === '') throw new Error('Secure store key must not be empty');
}

export type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/** Desktop bridge: explicit Tauri commands backed by the OS credential store (keyring). */
export function tauriSecureStoreBridge(invoke: TauriInvoke): SecureStoreBridge {
  return {
    get: async ({ key }) => ({ value: await invoke<string | null>('secure_get', { key }) }),
    set: async ({ key, value }) => {
      await invoke<null>('secure_set', { key, value });
    },
    remove: async ({ key }) => {
      await invoke<null>('secure_remove', { key });
    },
  };
}
