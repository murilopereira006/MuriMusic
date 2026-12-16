import { err, ok, type AccountScope, type AppError, type Result, scopeKey } from '@murimusic/core';
import { parseBaseUrl, type ServerCapabilities } from '@murimusic/opensubsonic';
import {
  loadVersioned,
  saveVersioned,
  type CredentialVault,
  type Credentials,
  type LocalStore,
  type VersionedSpec,
} from '@murimusic/storage';
import { z } from 'zod';

export interface SessionProfile {
  readonly scope: AccountScope;
  readonly baseUrl: string;
  readonly username: string;
  readonly authKind: Credentials['kind'];
}

export type SessionState =
  | { readonly status: 'signed_out' }
  | {
      readonly status: 'active';
      readonly profile: SessionProfile;
      readonly capabilities: ServerCapabilities;
      /** True when the last revalidation could not reach the server. */
      readonly offline: boolean;
    }
  | {
      readonly status: 'reauth_required';
      readonly profile: SessionProfile;
      readonly reason: AppError;
    };

export interface ValidatedSession {
  readonly username: string;
  readonly capabilities: ServerCapabilities;
}

/** Port: checks credentials against the server and reports capabilities. */
export interface SessionValidator {
  validate(request: {
    readonly baseUrl: string;
    readonly credentials: Credentials;
    readonly signal?: AbortSignal;
  }): Promise<Result<ValidatedSession, AppError>>;
}

/** Port: removes (or retains) downloads and other data that belong to an account scope. */
export interface AccountDataCleaner {
  clear(scope: AccountScope, options: { readonly keepDownloads: boolean }): Promise<void>;
}

const capabilitiesSchema = z.object({
  server: z.object({
    type: z.string().optional(),
    version: z.string().optional(),
    openSubsonic: z.boolean(),
  }),
  username: z.string().optional(),
  extensions: z.record(z.string(), z.array(z.number()).readonly()),
  features: z.object({
    formPost: z.boolean(),
    apiKeyAuth: z.boolean(),
    indexBasedQueue: z.boolean(),
    transcodeOffset: z.boolean(),
    songLyrics: z.boolean(),
    topSongsById: z.boolean(),
  }),
  permissions: z.object({ stream: z.boolean(), download: z.boolean(), share: z.boolean() }),
});
const scopeSchema = z.object({ serverId: z.string(), accountId: z.string() });
const documentSchema = z.object({
  active: z
    .object({
      baseUrl: z.string(),
      username: z.string(),
      authKind: z.enum(['password', 'apiKey']),
      capabilities: capabilitiesSchema,
    })
    .nullable(),
  retained: z.array(scopeSchema),
});
type SessionDocument = z.infer<typeof documentSchema>;

const SESSION_KEY = 'session';
const SPEC: VersionedSpec<SessionDocument> = {
  currentVersion: 1,
  schema: documentSchema,
  migrations: {},
};

export interface SessionManagerOptions {
  readonly store: LocalStore;
  readonly vault: CredentialVault;
  readonly validator: SessionValidator;
  readonly cleaner: AccountDataCleaner;
  readonly allowInsecureHttp?: boolean;
}

type Listener = (state: SessionState) => void;

/** Owns the single active account session. Nothing is persisted before the server accepted the login. */
export class SessionManager {
  private state: SessionState = { status: 'signed_out' };
  private retained: AccountScope[] = [];
  private readonly listeners = new Set<Listener>();

  constructor(private readonly options: SessionManagerOptions) {}

  getState(): SessionState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  lockedScopes(): readonly AccountScope[] {
    return this.retained;
  }

  async login(request: {
    readonly baseUrl: string;
    readonly credentials: Credentials;
    /** Explicit, per login consent to plain HTTP (local network servers). */
    readonly allowInsecureHttp?: boolean;
    readonly signal?: AbortSignal;
  }): Promise<Result<void, AppError>> {
    if (this.state.status !== 'signed_out')
      return err({ kind: 'invalid_input', field: 'session.active' });
    const base = parseBaseUrl(request.baseUrl, {
      allowInsecureHttp: request.allowInsecureHttp ?? this.options.allowInsecureHttp === true,
    });
    if (!base.ok) return base;

    const validated = await this.options.validator.validate({
      baseUrl: base.value,
      credentials: request.credentials,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    });
    if (!validated.ok) return validated;

    const scope: AccountScope = { serverId: base.value, accountId: validated.value.username };
    const saved = await this.options.vault.save(scope, request.credentials);
    if (!saved.ok) return saved;

    const retained = this.retained.filter((s) => scopeKey(s) !== scopeKey(scope));
    const persisted = await this.persist({
      active: {
        baseUrl: base.value,
        username: validated.value.username,
        authKind: request.credentials.kind,
        capabilities: validated.value.capabilities,
      },
      retained,
    });
    if (!persisted.ok) {
      await this.options.vault.remove(scope);
      return persisted;
    }
    this.retained = retained;
    this.setState({
      status: 'active',
      profile: {
        scope,
        baseUrl: base.value,
        username: validated.value.username,
        authKind: request.credentials.kind,
      },
      capabilities: validated.value.capabilities,
      offline: false,
    });
    return ok(undefined);
  }

  /** Loads the persisted session without touching the network. */
  async restore(): Promise<Result<void, AppError>> {
    const loaded = await loadVersioned(this.options.store, SESSION_KEY, SPEC);
    if (!loaded.ok) return loaded;
    if (loaded.value === null) return ok(undefined);
    this.retained = loaded.value.retained;
    const active = loaded.value.active;
    if (active === null) return ok(undefined);

    const scope: AccountScope = { serverId: active.baseUrl, accountId: active.username };
    const credentials = await this.options.vault.load(scope);
    if (!credentials.ok) return credentials;
    if (credentials.value === null) {
      await this.persist({ active: null, retained: this.retained });
      return ok(undefined);
    }
    this.setState({
      status: 'active',
      profile: {
        scope,
        baseUrl: active.baseUrl,
        username: active.username,
        authKind: active.authKind,
      },
      capabilities: active.capabilities as ServerCapabilities,
      offline: false,
    });
    return ok(undefined);
  }

  /** Re-checks the session online. Unreachable servers keep the offline session usable. */
  async revalidate(signal?: AbortSignal): Promise<Result<void, AppError>> {
    const current = this.state;
    if (current.status !== 'active')
      return err({ kind: 'invalid_input', field: 'session.inactive' });
    const credentials = await this.options.vault.load(current.profile.scope);
    if (!credentials.ok) return credentials;
    if (credentials.value === null) return err({ kind: 'storage', detail: 'credentials_missing' });

    const result = await this.options.validator.validate({
      baseUrl: current.profile.baseUrl,
      credentials: credentials.value,
      ...(signal === undefined ? {} : { signal }),
    });
    if (result.ok) {
      this.setState({ ...current, capabilities: result.value.capabilities, offline: false });
      await this.persist({
        active: {
          baseUrl: current.profile.baseUrl,
          username: current.profile.username,
          authKind: current.profile.authKind,
          capabilities: result.value.capabilities,
        },
        retained: this.retained,
      });
      return ok(undefined);
    }
    const error = result.error;
    if (error.kind === 'auth') {
      this.setState({ status: 'reauth_required', profile: current.profile, reason: error });
    } else if (error.kind === 'network' || error.kind === 'timeout') {
      this.setState({ ...current, offline: true });
    }
    return result;
  }

  async logout(options: { readonly keepDownloads: boolean }): Promise<Result<void, AppError>> {
    const current = this.state;
    if (current.status === 'signed_out') return ok(undefined);
    const scope = current.profile.scope;
    const removed = await this.options.vault.remove(scope);
    await this.options.cleaner.clear(scope, options);
    const retained = options.keepDownloads
      ? [...this.retained.filter((s) => scopeKey(s) !== scopeKey(scope)), scope]
      : this.retained.filter((s) => scopeKey(s) !== scopeKey(scope));
    const persisted = await this.persist({ active: null, retained });
    this.retained = retained;
    this.setState({ status: 'signed_out' });
    if (!removed.ok) return removed;
    return persisted;
  }

  private async persist(document: SessionDocument): Promise<Result<void, AppError>> {
    return saveVersioned(this.options.store, SESSION_KEY, SPEC, document);
  }

  private setState(next: SessionState): void {
    this.state = next;
    for (const listener of this.listeners) listener(next);
  }
}
