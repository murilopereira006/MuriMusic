import { err, ok, type AppError, type Result } from '@murimusic/core';
import {
  BrowsingApi,
  HomeApi,
  LyricsApi,
  PlaylistApi,
  ScrobbleApi,
  ShareApi,
  StarredApi,
  SearchApi,
  SubsonicClient,
  type HttpTransport,
  type ServerCapabilities,
} from '@murimusic/opensubsonic';
import type { SessionManager } from '@murimusic/platform';
import type { CredentialVault } from '@murimusic/storage';

/** API classes bound to the active account. Rebuilt whenever the session changes. */
export interface ApiSet {
  readonly client: SubsonicClient;
  readonly capabilities: ServerCapabilities;
  readonly home: HomeApi;
  readonly browse: BrowsingApi;
  readonly lyrics: LyricsApi;
  readonly playlists: PlaylistApi;
  readonly starred: StarredApi;
  readonly shares: ShareApi;
  readonly scrobble: ScrobbleApi;
  readonly username: string;
  readonly search: SearchApi;
}

export interface ApiProviderOptions {
  readonly session: SessionManager;
  readonly vault: CredentialVault;
  readonly transport: HttpTransport;
}

/** Builds (and caches) the API set for the active session using credentials from the vault. */
export class ApiProvider {
  private cached: { readonly key: object; readonly apis: ApiSet } | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly options: ApiProviderOptions) {
    options.session.subscribe(() => {
      this.cached = null;
      this.listeners.forEach((listener) => {
        listener();
      });
    });
  }

  /** Subscribe to account changes (cache invalidation signal for dependants). */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The API set if it was already built for the current session. */
  peek(): ApiSet | null {
    const state = this.options.session.getState();
    return this.cached !== null && this.cached.key === state ? this.cached.apis : null;
  }

  async get(): Promise<Result<ApiSet, AppError>> {
    const state = this.options.session.getState();
    if (state.status !== 'active') return err({ kind: 'auth', code: 40 });
    if (this.cached !== null && this.cached.key === state) return ok(this.cached.apis);

    const credentials = await this.options.vault.load(state.profile.scope);
    if (!credentials.ok) return credentials;
    if (credentials.value === null) return err({ kind: 'auth', code: 40 });

    const client = new SubsonicClient({
      baseUrl: state.profile.baseUrl,
      auth:
        credentials.value.kind === 'password'
          ? {
              kind: 'password',
              username: credentials.value.username,
              password: credentials.value.password,
            }
          : { kind: 'apiKey', apiKey: credentials.value.apiKey },
      transport: this.options.transport,
      formPost: state.capabilities.features.formPost,
    });
    const apis: ApiSet = {
      client,
      capabilities: state.capabilities,
      home: new HomeApi(client),
      browse: new BrowsingApi(client),
      lyrics: new LyricsApi(client),
      playlists: new PlaylistApi(client, state.profile.username),
      starred: new StarredApi(client),
      scrobble: new ScrobbleApi(client),
      shares: new ShareApi(client, { canShare: state.capabilities.permissions.share }),
      username: state.profile.username,
      search: new SearchApi(client),
    };
    this.cached = { key: state, apis };
    return ok(apis);
  }
}
