import {
  err,
  ok,
  type Album,
  type Artist,
  type Quality,
  type AppError,
  type Genre,
  type Lyrics,
  type Page,
  type Playlist,
  type PlaybackState,
  type Repeat,
  type Result,
  type Track,
} from '@murimusic/core';
import { createI18n, I18nProvider, type Language } from '@murimusic/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import type {
  AlbumDetailView,
  AlbumListKind,
  ArtistDetailView,
  ArtistInfoView,
  CatalogPort,
  HomeData,
  SearchResultsView,
} from './catalog/ports';
import {
  EMPTY_DOWNLOADS_VIEW,
  collectionId,
  type CollectionRef,
  type DownloadsPort,
  type DownloadsView,
} from './downloads/ports';
import type {
  ConflictChoice,
  FavoriteTarget,
  FavoritesPort,
  PlaylistView,
  PlaylistsPort,
  StarredView,
  WriteOutcome,
} from './library/ports';
import type { CreatedShare, SharePort, SystemSharePort } from './share/ports';
import { EMPTY_SYNC_VIEW, type SyncPort, type SyncView } from './sync/ports';
import type { PlayerPort } from './player/ports';
import {
  ServicesProvider,
  type AppServices,
  type LoginRequest,
  type PreferencesPort,
  type PreferencesView,
  type SessionPort,
  type SessionView,
} from './services';
import type { ThemeMode } from './theme';

/** Session double that records calls. */
export class FakeSession implements SessionPort {
  readonly logins: LoginRequest[] = [];
  readonly logouts: { keepDownloads: boolean }[] = [];
  loginResult: Result<void, AppError> | Promise<Result<void, AppError>> = ok(undefined);
  private listeners = new Set<() => void>();

  constructor(private view: SessionView = { status: 'signed_out' }) {}

  getView(): SessionView {
    return this.view;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  set(view: SessionView): void {
    this.view = view;
    this.listeners.forEach((l) => {
      l();
    });
  }
  async login(request: LoginRequest): Promise<Result<void, AppError>> {
    this.logins.push(request);
    return this.loginResult;
  }
  async logout(options: { keepDownloads: boolean }): Promise<void> {
    this.logouts.push(options);
    this.set({ status: 'signed_out' });
    await Promise.resolve();
  }
}

export class FakePreferences implements PreferencesPort {
  private listeners = new Set<() => void>();
  constructor(private view: PreferencesView = { theme: 'system', language: 'pt-BR' }) {}
  getView(): PreferencesView {
    return this.view;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  setTheme(theme: ThemeMode): void {
    this.view = { ...this.view, theme };
    this.listeners.forEach((l) => {
      l();
    });
  }
  setLanguage(language: Language): void {
    this.view = { ...this.view, language };
    this.listeners.forEach((l) => {
      l();
    });
  }
}

export const artistOf = (id: string, name: string): Artist => ({ id, name });

export const album = (id: string, name: string, artist = 'Artista'): Album => ({
  id,
  name,
  artist,
  coverArt: `cover-${id}`,
});

export const track = (id: string, title: string, artist = 'Artista'): Track => ({
  id,
  title,
  artist,
  album: 'Disco',
  albumId: 'al',
  coverArt: 'cover-al',
  durationMs: 61_000,
});

const EMPTY_PAGE: Result<Page<Album>, AppError> = ok({ items: [], nextOffset: null });

const EMPTY_PLAYBACK: PlaybackState = {
  queue: [],
  currentEntryId: null,
  positionMs: 0,
  durationMs: null,
  status: 'idle',
  shuffle: false,
  repeat: 'off',
  revision: 0,
};

export class FakePlayer implements PlayerPort {
  readonly played: { ids: string[]; startIndex: number }[] = [];
  readonly calls: string[] = [];
  private listeners = new Set<() => void>();
  constructor(private view: PlaybackState = EMPTY_PLAYBACK) {}

  getView(): PlaybackState {
    return this.view;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  set(view: PlaybackState): void {
    this.view = view;
    this.listeners.forEach((l) => {
      l();
    });
  }
  private record(name: string): Promise<void> {
    this.calls.push(name);
    return Promise.resolve();
  }
  playTracks(tracks: readonly Track[], startIndex: number): Promise<void> {
    this.played.push({ ids: tracks.map((t) => t.id), startIndex });
    return Promise.resolve();
  }
  toggle(): Promise<void> {
    return this.record('toggle');
  }
  next(): Promise<void> {
    return this.record('next');
  }
  previous(): Promise<void> {
    return this.record('previous');
  }
  seek(positionMs: number): Promise<void> {
    return this.record(`seek:${String(positionMs)}`);
  }
  setShuffle(enabled: boolean): Promise<void> {
    return this.record(`shuffle:${String(enabled)}`);
  }
  setRepeat(mode: Repeat): Promise<void> {
    return this.record(`repeat:${mode}`);
  }
  addToEnd(tracks: readonly Track[]): Promise<void> {
    return this.record(`addToEnd:${tracks.map((t) => t.id).join(',')}`);
  }
  playNext(tracks: readonly Track[]): Promise<void> {
    return this.record(`playNext:${tracks.map((t) => t.id).join(',')}`);
  }
  moveEntry(entryId: string, toIndex: number): Promise<void> {
    return this.record(`move:${entryId}:${String(toIndex)}`);
  }
  removeEntry(entryId: string): Promise<void> {
    return this.record(`remove:${entryId}`);
  }
  clear(): Promise<void> {
    return this.record('clear');
  }
  jumpTo(entryId: string): Promise<void> {
    return this.record(`jumpTo:${entryId}`);
  }
}

export const EMPTY_DOWNLOADS = EMPTY_DOWNLOADS_VIEW;

const APPLIED: Result<WriteOutcome, AppError> = ok({ status: 'applied' });

export class FakePlaylists implements PlaylistsPort {
  lists: Result<readonly Playlist[], AppError> = ok([]);
  views = new Map<string, Result<PlaylistView, AppError>>();
  /** Outcome returned by every write; tests change it to simulate offline, uncertain… */
  outcome: Result<WriteOutcome, AppError> = APPLIED;
  readonly calls: string[] = [];

  list(): Promise<Result<readonly Playlist[], AppError>> {
    return Promise.resolve(this.lists);
  }
  get(id: string): Promise<Result<PlaylistView, AppError>> {
    return Promise.resolve(this.views.get(id) ?? err({ kind: 'not_found' }));
  }
  private write(call: string): Promise<Result<WriteOutcome, AppError>> {
    this.calls.push(call);
    return Promise.resolve(this.outcome);
  }
  create(name: string, trackIds: readonly string[]) {
    return this.write(`create:${name}:${trackIds.join(',')}`);
  }
  rename(id: string, name: string) {
    return this.write(`rename:${id}:${name}`);
  }
  removeAt(id: string, index: number) {
    return this.write(`removeAt:${id}:${String(index)}`);
  }
  add(id: string, trackIds: readonly string[]) {
    return this.write(`add:${id}:${trackIds.join(',')}`);
  }
  delete(id: string) {
    return this.write(`delete:${id}`);
  }
  resolveConflict(id: string, choice: ConflictChoice) {
    return this.write(`resolve:${id}:${choice}`);
  }
}

export class FakeFavorites implements FavoritesPort {
  starredResult: Result<StarredView, AppError> = ok({ songs: [], albums: [], artists: [] });
  setResult: Result<'applied' | 'queued', AppError> = ok('applied');
  readonly sets: { target: FavoriteTarget; id: string; starred: boolean }[] = [];

  starred(): Promise<Result<StarredView, AppError>> {
    return Promise.resolve(this.starredResult);
  }
  set(target: FavoriteTarget, id: string, starred: boolean) {
    this.sets.push({ target, id, starred });
    return Promise.resolve(this.setResult);
  }
}

export class FakeShare implements SharePort {
  result: Result<CreatedShare, AppError> = ok({ url: 'https://music.example.test/share/abc' });
  readonly requests: { ids: readonly string[]; description?: string; expiresAtMs: number }[] = [];
  create(request: { ids: readonly string[]; description?: string; expiresAtMs: number }) {
    this.requests.push(request);
    return Promise.resolve(this.result);
  }
}

export class FakeSystemShare implements SystemSharePort {
  canShare = false;
  copyOk = true;
  readonly copied: string[] = [];
  readonly shared: { url: string; title: string }[] = [];
  share(url: string, title: string): Promise<void> {
    this.shared.push({ url, title });
    return Promise.resolve();
  }
  copy(text: string): Promise<boolean> {
    if (this.copyOk) this.copied.push(text);
    return Promise.resolve(this.copyOk);
  }
}

export class FakeSync implements SyncPort {
  readonly calls: string[] = [];
  private listeners = new Set<() => void>();
  constructor(private view: SyncView = EMPTY_SYNC_VIEW) {}
  getView(): SyncView {
    return this.view;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  set(view: SyncView): void {
    this.view = view;
    this.listeners.forEach((l) => {
      l();
    });
  }
  syncNow(): Promise<void> {
    this.calls.push('syncNow');
    return Promise.resolve();
  }
  retry(id: string): Promise<void> {
    this.calls.push(`retry:${id}`);
    return Promise.resolve();
  }
  discard(id: string): Promise<void> {
    this.calls.push(`discard:${id}`);
    return Promise.resolve();
  }
}

export class FakeDownloads implements DownloadsPort {
  readonly requests: { ref: CollectionRef; ids: string[] }[] = [];
  readonly removed: string[] = [];
  readonly calls: string[] = [];
  downloadResult: Result<void, AppError> = ok(undefined);
  private listeners = new Set<() => void>();
  constructor(private view: DownloadsView = EMPTY_DOWNLOADS) {}

  getView(): DownloadsView {
    return this.view;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  set(view: DownloadsView): void {
    this.view = view;
    this.listeners.forEach((l) => {
      l();
    });
  }
  download(ref: CollectionRef, tracks: readonly Track[]): Promise<Result<void, AppError>> {
    this.requests.push({ ref, ids: tracks.map((t) => t.id) });
    if (this.downloadResult.ok) {
      this.set({
        ...this.view,
        collections: {
          ...this.view.collections,
          [collectionId(ref)]: { downloaded: 0, total: tracks.length },
        },
      });
    }
    return Promise.resolve(this.downloadResult);
  }
  remove(ref: CollectionRef): Promise<void> {
    this.removed.push(collectionId(ref));
    const rest = Object.fromEntries(
      Object.entries(this.view.collections).filter(([key]) => key !== collectionId(ref)),
    );
    this.set({ ...this.view, collections: rest });
    return Promise.resolve();
  }
  setQuality(quality: Quality): void {
    this.calls.push(`quality:${quality}`);
    this.set({ ...this.view, quality });
  }
  setWifiOnly(value: boolean): void {
    this.calls.push(`wifiOnly:${String(value)}`);
    this.set({ ...this.view, wifiOnly: value });
  }
  clearCache(): Promise<void> {
    this.calls.push('clearCache');
    return Promise.resolve();
  }
  pause(id: string): Promise<void> {
    this.calls.push(`pause:${id}`);
    return Promise.resolve();
  }
  resume(id: string): Promise<void> {
    this.calls.push(`resume:${id}`);
    return Promise.resolve();
  }
  retry(id: string): Promise<void> {
    this.calls.push(`retry:${id}`);
    return Promise.resolve();
  }
  cancel(id: string): Promise<void> {
    this.calls.push(`cancel:${id}`);
    return Promise.resolve();
  }
}

export class FakeCatalog implements CatalogPort {
  home: HomeData = {
    recent: ok([]),
    frequent: ok([]),
    newest: ok([]),
    starred: ok([]),
    discover: ok([]),
  };
  homeCalls = 0;
  /** When set, `loadHome` waits for it (to observe loading states). */
  homeGate: Promise<void> | null = null;
  pages: Result<Page<Album>, AppError>[] = [];
  readonly albumListCalls: { kind: AlbumListKind; offset: number }[] = [];
  genreList: Result<readonly Genre[], AppError> = ok([]);
  searchResult: Result<SearchResultsView, AppError> = ok({
    artists: { items: [], nextOffset: null },
    albums: { items: [], nextOffset: null },
    songs: { items: [], nextOffset: null },
  });
  readonly searchCalls: string[] = [];
  genrePages: Result<Page<Track>, AppError>[] = [];
  readonly genreCalls: { genre: string; offset: number }[] = [];
  albumResult: Result<AlbumDetailView, AppError> = err({ kind: 'not_found' });
  artistResult: Result<ArtistDetailView, AppError> = err({ kind: 'not_found' });
  artistInfoResult: Result<ArtistInfoView, AppError> = ok({ biography: '', similarArtists: [] });
  topSongsResult: Result<readonly Track[], AppError> = ok([]);
  lyricsResult: Result<Lyrics | null, AppError> = ok(null);
  similarResult: Result<readonly Track[], AppError> = ok([]);
  readonly similarCalls: string[] = [];

  async loadHome(): Promise<HomeData> {
    this.homeCalls += 1;
    if (this.homeGate !== null) await this.homeGate;
    return this.home;
  }
  albumList(kind: AlbumListKind, offset: number): Promise<Result<Page<Album>, AppError>> {
    this.albumListCalls.push({ kind, offset });
    return Promise.resolve(this.pages.shift() ?? EMPTY_PAGE);
  }
  search(query: string): Promise<Result<SearchResultsView, AppError>> {
    this.searchCalls.push(query);
    return Promise.resolve(this.searchResult);
  }
  genres(): Promise<Result<readonly Genre[], AppError>> {
    return Promise.resolve(this.genreList);
  }
  songsByGenre(genre: string, offset: number): Promise<Result<Page<Track>, AppError>> {
    this.genreCalls.push({ genre, offset });
    return Promise.resolve(this.genrePages.shift() ?? ok({ items: [], nextOffset: null }));
  }
  album(): Promise<Result<AlbumDetailView, AppError>> {
    return Promise.resolve(this.albumResult);
  }
  artist(): Promise<Result<ArtistDetailView, AppError>> {
    return Promise.resolve(this.artistResult);
  }
  artistInfo(): Promise<Result<ArtistInfoView, AppError>> {
    return Promise.resolve(this.artistInfoResult);
  }
  lyrics(): Promise<Result<Lyrics | null, AppError>> {
    return Promise.resolve(this.lyricsResult);
  }
  similarSongs(trackId: string): Promise<Result<readonly Track[], AppError>> {
    this.similarCalls.push(trackId);
    return Promise.resolve(this.similarResult);
  }
  topSongs(): Promise<Result<readonly Track[], AppError>> {
    return Promise.resolve(this.topSongsResult);
  }
  coverUrl(coverArt: string | undefined, size: number): string | undefined {
    return coverArt === undefined ? undefined : `https://img.test/${coverArt}?s=${String(size)}`;
  }
}

export function activeView(
  overrides: Partial<Extract<SessionView, { status: 'active' }>> = {},
): SessionView {
  return {
    status: 'active',
    username: 'ana',
    serverUrl: 'https://music.example.test/navidrome',
    offline: false,
    permissions: { download: true, share: true },
    ...overrides,
  };
}

export const failure = (error: AppError): Result<void, AppError> => err(error);

export interface RenderOptions {
  readonly services?: Partial<AppServices>;
  readonly language?: Language;
  readonly route?: string;
}

/** Renders UI with i18n, router, query client and fake services, the way the app composes them. */
export async function renderWithApp(ui: ReactElement, options: RenderOptions = {}) {
  const i18n = await createI18n(options.language ?? 'pt-BR');
  const services: AppServices = {
    session: new FakeSession(activeView()),
    preferences: new FakePreferences(),
    catalog: new FakeCatalog(),
    offline: { downloadedAlbums: () => [], searchTracks: () => [] },
    player: new FakePlayer(),
    downloads: new FakeDownloads(),
    playlists: new FakePlaylists(),
    favorites: new FakeFavorites(),
    sync: new FakeSync(),
    share: new FakeShare(),
    system: new FakeSystemShare(),
    ...options.services,
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <ServicesProvider services={services}>
          <MemoryRouter initialEntries={[options.route ?? '/']}>{ui}</MemoryRouter>
        </ServicesProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { ...result, services, queryClient };
}
