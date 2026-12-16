import { err, ok, type AccountScope, type AppError, type Result } from '@murimusic/core';
import { z } from 'zod';
import { scopeDirName } from './scope-dir';

/** Platform keystore port (Keychain, Android Keystore, Credential Manager, Secret Service). */
export interface SecureStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export type Credentials =
  | { readonly kind: 'password'; readonly username: string; readonly password: string }
  | { readonly kind: 'apiKey'; readonly username?: string; readonly apiKey: string };

const credentialsSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('password'),
    username: z.string().min(1),
    password: z.string().min(1),
  }),
  z.object({
    kind: z.literal('apiKey'),
    username: z.string().min(1).optional(),
    apiKey: z.string().min(1),
  }),
]);

const KEY_PREFIX = 'muri.cred.';
const unavailable: AppError = { kind: 'storage', detail: 'secure_store_unavailable' };

/**
 * Stores account credentials in the platform keystore only. Any keystore failure is surfaced as a
 * typed error: there is deliberately no fallback to plain storage (fail closed).
 */
export class CredentialVault {
  constructor(private readonly store: SecureStore) {}

  async save(scope: AccountScope, credentials: Credentials): Promise<Result<void, AppError>> {
    const field = firstEmptySecret(credentials);
    if (field !== null) return err({ kind: 'invalid_input', field });
    try {
      await this.store.set(await this.key(scope), JSON.stringify(credentials));
      return ok(undefined);
    } catch {
      return err(unavailable);
    }
  }

  async load(scope: AccountScope): Promise<Result<Credentials | null, AppError>> {
    let raw: string | null;
    try {
      raw = await this.store.get(await this.key(scope));
    } catch {
      return err(unavailable);
    }
    if (raw === null) return ok(null);
    try {
      const parsed = credentialsSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return ok(parsed.data as Credentials);
    } catch {
      // fall through to the typed error below
    }
    return err({ kind: 'storage', detail: 'invalid_credentials' });
  }

  async remove(scope: AccountScope): Promise<Result<void, AppError>> {
    try {
      await this.store.remove(await this.key(scope));
      return ok(undefined);
    } catch {
      return err(unavailable);
    }
  }

  private async key(scope: AccountScope): Promise<string> {
    return `${KEY_PREFIX}${await scopeDirName(scope)}`;
  }
}

function firstEmptySecret(credentials: Credentials): string | null {
  if (credentials.kind === 'password') {
    if (credentials.username === '') return 'username';
    return credentials.password === '' ? 'password' : null;
  }
  return credentials.apiKey === '' ? 'apiKey' : null;
}
