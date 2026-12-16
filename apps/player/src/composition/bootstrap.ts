import { Capacitor } from '@capacitor/core';
import { FetchTransport, type HttpTransport } from '@murimusic/opensubsonic';
import {
  BridgeSecureStore,
  LocalStorageFileSystem,
  OpenSubsonicValidator,
  SessionManager,
  capacitorSecureStoreBridge,
  tauriSecureStoreBridge,
  type StorageLike,
  type TauriInvoke,
} from '@murimusic/platform';
import { AtomicJsonStore, CredentialVault, type SecureStore } from '@murimusic/storage';
import { ApiProvider } from './api-provider';
import { createCatalogPort } from './catalog-adapter';
import { MemorySecureStore } from '@murimusic/storage/testing';
import { PlayerController } from '@murimusic/audio';
import { MachineAudioEngine } from '@murimusic/audio/testing';
import { createI18n, detectLanguage, type I18nInstance } from '@murimusic/i18n';
import { applyTheme, type AppServices, type ThemeMode } from '@murimusic/ui';
import { createPreferences } from './preferences';
import { createPlayerPort } from './player-adapter';
import { createSessionPort } from './session-adapter';

export type RuntimePlatform = 'capacitor' | 'tauri' | 'web';

export interface RuntimeEnvironment {
  readonly platform: RuntimePlatform;
  readonly storage: StorageLike;
  readonly languages: readonly string[];
  readonly prefersDark: () => boolean;
  readonly root: {
    lang: string;
    readonly dataset: Record<string, string | undefined>;
    readonly style: { colorScheme: string };
  };
  readonly tauriInvoke?: TauriInvoke;
  /** Replaceable HTTP transport (tests, native HTTP); defaults to fetch. */
  readonly transport?: HttpTransport;
}

export interface Bootstrapped {
  readonly services: AppServices;
  readonly i18n: I18nInstance;
  readonly session: SessionManager;
}

/**
 * Secure storage per platform. On the plain web harness credentials live in memory only (they are
 * lost on reload), never in `localStorage`.
 */
export function createSecureStore(env: RuntimeEnvironment): SecureStore {
  if (env.platform === 'capacitor') return new BridgeSecureStore(capacitorSecureStoreBridge());
  if (env.platform === 'tauri' && env.tauriInvoke !== undefined) {
    return new BridgeSecureStore(tauriSecureStoreBridge(env.tauriInvoke));
  }
  return new MemorySecureStore();
}

export function detectPlatform(tauriPresent: boolean): RuntimePlatform {
  if (Capacitor.isNativePlatform()) return 'capacitor';
  return tauriPresent ? 'tauri' : 'web';
}

export async function bootstrap(env: RuntimeEnvironment): Promise<Bootstrapped> {
  const language = detectLanguage(env.languages);
  const i18n = await createI18n(language);
  env.root.lang = language;

  const applyCurrentTheme = (mode: ThemeMode): void => {
    applyTheme(env.root, mode, env.prefersDark());
  };
  const preferences = createPreferences({
    storage: env.storage,
    detectedLanguage: language,
    onTheme: applyCurrentTheme,
    onLanguage: (next) => {
      env.root.lang = next;
      void i18n.changeLanguage(next);
    },
  });
  const initial = preferences.getView();
  applyCurrentTheme(initial.theme);
  if (initial.language !== language) {
    env.root.lang = initial.language;
    await i18n.changeLanguage(initial.language);
  }

  const transport = env.transport ?? new FetchTransport();
  const vault = new CredentialVault(createSecureStore(env));
  const session = new SessionManager({
    store: new AtomicJsonStore(new LocalStorageFileSystem(env.storage, 'muri'), 'app'),
    vault,
    validator: new OpenSubsonicValidator({ transport }),
    cleaner: { clear: () => Promise.resolve() },
  });
  await session.restore();
  const apis = new ApiProvider({ session, vault, transport });

  // The browser harness plays through the simulated engine; native engines replace it per platform.
  const controller = new PlayerController({
    engine: new MachineAudioEngine(),
    store: new AtomicJsonStore(new LocalStorageFileSystem(env.storage, 'muri'), 'player'),
  });
  await controller.start();

  return {
    services: {
      session: createSessionPort(session),
      preferences,
      catalog: createCatalogPort(apis),
      offline: { downloadedAlbums: () => [], searchTracks: () => [] },
      player: createPlayerPort(controller),
    },
    i18n,
    session,
  };
}
