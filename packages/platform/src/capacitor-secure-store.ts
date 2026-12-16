import { registerPlugin } from '@capacitor/core';
import type { SecureStoreBridge } from './secure-store';

/** Proxy to the native plugin: Keychain on iOS, Android Keystore on Android. */
export function capacitorSecureStoreBridge(): SecureStoreBridge {
  return registerPlugin<SecureStoreBridge>('MuriSecureStore');
}
