import type { AppError, PlaybackState, Result } from '@murimusic/core';
import type { Language } from '@murimusic/i18n';
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { CatalogPort, OfflineCatalogPort } from './catalog/ports';
import type { DownloadsPort, DownloadsView } from './downloads/ports';
import type { SharePort, SystemSharePort } from './share/ports';
import type { SyncPort, SyncView } from './sync/ports';
import type { FavoritesPort, PlaylistsPort } from './library/ports';
import type { PlayerPort } from './player/ports';
import type { ThemeMode } from './theme';

/** What the UI needs to know about the session; adapters map the real session manager to it. */
export type SessionView =
  | { readonly status: 'signed_out' }
  | {
      readonly status: 'active';
      readonly username: string;
      readonly serverUrl: string;
      readonly offline: boolean;
      readonly permissions: { readonly download: boolean; readonly share: boolean };
    }
  | { readonly status: 'reauth_required'; readonly username: string; readonly serverUrl: string };

export type LoginAuth =
  | { readonly kind: 'password'; readonly username: string; readonly password: string }
  | { readonly kind: 'apiKey'; readonly apiKey: string };

export interface LoginRequest {
  readonly serverUrl: string;
  readonly auth: LoginAuth;
  readonly allowInsecureHttp: boolean;
}

export interface SessionPort {
  getView(): SessionView;
  subscribe(listener: () => void): () => void;
  login(request: LoginRequest): Promise<Result<void, AppError>>;
  logout(options: { readonly keepDownloads: boolean }): Promise<void>;
}

export interface PreferencesView {
  readonly theme: ThemeMode;
  readonly language: Language;
}

export interface PreferencesPort {
  getView(): PreferencesView;
  subscribe(listener: () => void): () => void;
  setTheme(mode: ThemeMode): void;
  setLanguage(language: Language): void;
}

/** Everything the screens may call. UI code never imports HTTP, storage or platform modules. */
export interface AppServices {
  readonly session: SessionPort;
  readonly preferences: PreferencesPort;
  readonly catalog: CatalogPort;
  readonly offline: OfflineCatalogPort;
  readonly player: PlayerPort;
  readonly volume?: { readonly level: number; set(percent: number): Promise<boolean> };
  readonly downloads: DownloadsPort;
  readonly playlists: PlaylistsPort;
  readonly favorites: FavoritesPort;
  readonly sync: SyncPort;
  readonly share: SharePort;
  readonly system: SystemSharePort;
}

const ServicesContext = createContext<AppServices | null>(null);

export function ServicesProvider({
  services,
  children,
}: {
  readonly services: AppServices;
  readonly children: ReactNode;
}) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (services === null) throw new Error('ServicesProvider is missing');
  return services;
}

export function useSession(): SessionView {
  const { session } = useServices();
  return useSyncExternalStore(
    (listener) => session.subscribe(listener),
    () => session.getView(),
  );
}

export function usePreferences(): PreferencesView {
  const { preferences } = useServices();
  return useSyncExternalStore(
    (listener) => preferences.subscribe(listener),
    () => preferences.getView(),
  );
}

export function useDownloads(): DownloadsView {
  const { downloads } = useServices();
  return useSyncExternalStore(
    (listener) => downloads.subscribe(listener),
    () => downloads.getView(),
  );
}

export function usePlayerView(): PlaybackState {
  const { player } = useServices();
  return useSyncExternalStore(
    (listener) => player.subscribe(listener),
    () => player.getView(),
  );
}

export function useSync(): SyncView {
  const { sync } = useServices();
  return useSyncExternalStore(
    (listener) => sync.subscribe(listener),
    () => sync.getView(),
  );
}
