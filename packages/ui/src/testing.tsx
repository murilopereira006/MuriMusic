import { err, ok, type Album, type AppError, type Page, type Result } from '@murimusic/core';
import { createI18n, I18nProvider, type Language } from '@murimusic/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import type { AlbumListKind, CatalogPort, HomeData } from './catalog/ports';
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

export const album = (id: string, name: string, artist = 'Artista'): Album => ({
  id,
  name,
  artist,
  coverArt: `cover-${id}`,
});

const EMPTY_PAGE: Result<Page<Album>, AppError> = ok({ items: [], nextOffset: null });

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

  async loadHome(): Promise<HomeData> {
    this.homeCalls += 1;
    if (this.homeGate !== null) await this.homeGate;
    return this.home;
  }
  albumList(kind: AlbumListKind, offset: number): Promise<Result<Page<Album>, AppError>> {
    this.albumListCalls.push({ kind, offset });
    return Promise.resolve(this.pages.shift() ?? EMPTY_PAGE);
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
    offline: { downloadedAlbums: () => [] },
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
