import { desktopMedia } from './desktop-media';
import { scopeDirName } from '@murimusic/storage';
import { Capacitor } from '@capacitor/core';
import { FetchTransport, type BinaryTransport, type HttpTransport } from '@murimusic/opensubsonic';
import { MemoryMediaFiles } from '@murimusic/offline/testing';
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
import { NativeAudioEngine, PlayerController, type NativeBridge } from '@murimusic/audio';
import { createAudioEngine } from './engine-factory';
import { err, scopeKey } from '@murimusic/core';
import { createI18n, detectLanguage, type I18nInstance } from '@murimusic/i18n';
import { applyTheme, type AppServices, type ThemeMode } from '@murimusic/ui';
import { AccountSync } from './account-sync';
import { SyncService } from './sync-service';
import { AccountDownloads } from './account-downloads';
import { DownloadsService } from './downloads-service';
import {
  createFavoritesPort,
  createPlaylistsPort,
  createSharePort,
  createSystemShare,
} from './library-adapters';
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
  /** Native audio bridge (Tauri commands + state events). Without it the harness engine is used. */
  readonly tauriAudio?: NativeBridge;
  /** Replaceable HTTP transport (tests, native HTTP); defaults to fetch. */
  readonly transport?: HttpTransport;
  /** Replaceable binary transport for media downloads; defaults to fetch. */
  readonly binaryTransport?: BinaryTransport;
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

  // The simulated engine is for the browser harness only; Tauri plays through the native engine.
  const desktop = env.platform === 'tauri' ? env.tauriAudio : undefined;
  const media = desktop
    ? desktopMedia((path, operation) => desktop.invoke('media_file', { path, operation }))
    : undefined;
  const engine = createAudioEngine({
    platform: env.platform,
    ...(env.tauriAudio === undefined ? {} : { bridge: env.tauriAudio }),
    resolver: {
      ...(media
        ? {
            local: {
              lookup: async (id: string) => {
                const path = await downloads.localPath(id);
                return path ? { kind: 'download' as const, uri: await media.location(path) } : null;
              },
            },
          }
        : {}),
      streamUrl: (trackId) => {
        const api = apis.peek();
        if (api === null) throw new Error('auth');
        return api.client.buildUrl('stream', [['id', trackId]]);
      },
      online: () => {
        const state = session.getState();
        return state.status === 'active' && !state.offline;
      },
    },
  });
  if (engine instanceof NativeAudioEngine) await engine.start();
  // A previous account's queue must never be resolved against new credentials.
  let queueStore: Promise<AtomicJsonStore> | null = null;
  const controller = new PlayerController({
    engine,
    store: {
      read: async (key) => (await queueStore)?.read(key) ?? null,
      writeAtomic: async (key, value) => {
        await (await queueStore)?.writeAtomic(key, value);
      },
      remove: async (key) => {
        await (await queueStore)?.remove(key);
      },
    },
  });
  await controller.start();

  // Media files live in memory on the web harness; native file adapters replace this per platform.
  const files = media ?? new MemoryMediaFiles();
  const downloads = new AccountDownloads(async () => {
    const state = session.getState();
    if (state.status !== 'active') return err({ kind: 'auth', code: 40 });
    const api = await apis.get();
    if (!api.ok) return api;
    return DownloadsService.create({
      store: new AtomicJsonStore(new LocalStorageFileSystem(env.storage, 'muri'), 'offline'),
      scope: state.profile.scope,
      files,
      binary: env.binaryTransport ?? new FetchTransport(),
      dir: media ? await scopeDirName(state.profile.scope) : 'media',
      client: () => api.value.client,
      canDownload: () => {
        const current = session.getState();
        return current.status === 'active' && current.capabilities.permissions.download;
      },
      prefs: env.storage,
      fetchLyrics: (track) =>
        api.value.lyrics.getLyrics({ songId: track.id, artist: track.artist, title: track.title }),
      playingTrackIds: () => {
        const view = controller.getState();
        return new Set(
          view.queue.filter((e) => e.entryId === view.currentEntryId).map((e) => e.track.id),
        );
      },
    });
  });
  const isOffline = (): boolean => {
    const state = session.getState();
    return state.status === 'active' && state.offline;
  };
  const sync = new AccountSync(async () => {
    const state = session.getState();
    if (state.status !== 'active') return err({ kind: 'auth', code: 40 });
    const api = await apis.get();
    if (!api.ok) return api;
    return SyncService.create({
      store: new AtomicJsonStore(new LocalStorageFileSystem(env.storage, 'muri'), 'sync'),
      scope: state.profile.scope,
      apis: api.value,
      isOffline,
    });
  }, isOffline);
  let wasOffline = isOffline();
  let activeAccount: string | null = null;
  const syncAccountServices = (): void => {
    const state = session.getState();
    const offlineNow = isOffline();
    if (state.status !== 'active') {
      queueStore = null;
      if (activeAccount !== null) void controller.clear().catch(() => undefined);
      activeAccount = null;
      downloads.deactivate();
      sync.deactivate();
    } else {
      const account = scopeKey(state.profile.scope);
      if (account !== activeAccount) {
        // New account (or first start): build its services once, not on every state change.
        activeAccount = account;
        queueStore = scopeDirName(state.profile.scope).then(
          (dir) =>
            new AtomicJsonStore(new LocalStorageFileSystem(env.storage, 'muri'), 'player-' + dir),
        );
        // Reattach only after API and media are ready. Never overwrite a new user selection.
        void downloads
          .activate()
          .then(async (result) => {
            if (
              result.ok &&
              account === activeAccount &&
              controller.getState().queue.length === 0
            ) {
              await controller.start();
            }
          })
          .catch(() => undefined);
        void sync.activate().then(() => (offlineNow ? undefined : sync.syncNow()));
      } else if (wasOffline && !offlineNow) {
        // Reconnect: replay what was queued offline, in order.
        void sync.syncNow();
      }
    }
    wasOffline = offlineNow;
  };
  session.subscribe(syncAccountServices);
  syncAccountServices();

  return {
    services: {
      session: createSessionPort(session),
      preferences,
      catalog: createCatalogPort(apis, {
        offlineLyrics: (id) => downloads.lyricsOf(id),
        isOffline: () => {
          const state = session.getState();
          return state.status === 'active' && state.offline;
        },
      }),
      offline: downloads,
      player: createPlayerPort(controller),
      ...(env.platform === 'tauri' && env.tauriAudio
        ? { volume: desktopVolume(env.tauriAudio) }
        : {}),
      downloads,
      playlists: createPlaylistsPort(apis, sync),
      favorites: createFavoritesPort(apis, sync),
      sync,
      share: createSharePort(apis),
      system: createSystemShare(),
    },
    i18n,
    session,
  };
}

// Serialize commits so a delayed IPC response cannot overwrite a newer level.
function desktopVolume(bridge: NativeBridge) {
  let level = 100;
  let last = Promise.resolve(true);
  return {
    get level() {
      return level;
    },
    set(percent: number) {
      last = last.then(async () => {
        try {
          const accepted = await bridge.invoke<boolean>('audio_set_volume', { percent });
          if (accepted) level = percent;
          return accepted;
        } catch {
          return false;
        }
      });
      return last;
    },
  };
}
