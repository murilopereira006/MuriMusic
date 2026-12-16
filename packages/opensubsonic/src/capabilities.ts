import { err, ok, type AppError, type Result } from '@murimusic/core';
import { z } from 'zod';
import type { SubsonicClient } from './client';

export interface ServerCapabilities {
  readonly server: {
    readonly type?: string;
    readonly version?: string;
    readonly openSubsonic: boolean;
  };
  readonly username: string | undefined;
  /** Announced OpenSubsonic extensions with their versions. Never inferred from the server version. */
  readonly extensions: Readonly<Record<string, readonly number[]>>;
  readonly features: {
    readonly formPost: boolean;
    readonly apiKeyAuth: boolean;
    readonly indexBasedQueue: boolean;
    readonly transcodeOffset: boolean;
    readonly songLyrics: boolean;
    readonly topSongsById: boolean;
  };
  readonly permissions: {
    readonly stream: boolean;
    readonly download: boolean;
    readonly share: boolean;
  };
}

const extensionsSchema = z.object({
  openSubsonicExtensions: z.array(
    z.object({ name: z.string(), versions: z.array(z.number()).default([]) }),
  ),
});
const userSchema = z.object({
  user: z.looseObject({
    username: z.string().optional(),
    streamRole: z.boolean().optional(),
    downloadRole: z.boolean().optional(),
    shareRole: z.boolean().optional(),
  }),
});
const tokenInfoSchema = z.object({ tokenInfo: z.object({ username: z.string().min(1) }) });
const pingSchema = z.looseObject({
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
});

const API_KEY_EXTENSION = 'apiKeyAuthentication';

/**
 * Discovers what the server can do. Order matters: extensions (no auth) → ping (validates the
 * session) → identity and permissions. Capabilities are never guessed from the server version.
 */
export async function negotiateCapabilities(
  client: SubsonicClient,
  options: { readonly signal?: AbortSignal } = {},
): Promise<Result<ServerCapabilities, AppError>> {
  const signalOptions = options.signal === undefined ? {} : { signal: options.signal };
  const extensions = await loadExtensions(client, signalOptions);
  const usesApiKey = client.authKind === 'apiKey';
  if (usesApiKey && !(API_KEY_EXTENSION in extensions)) {
    return err({ kind: 'unsupported', feature: API_KEY_EXTENSION });
  }

  const ping = await client.call('ping', [], signalOptions);
  if (!ping.ok) return ping;
  const serverInfo = pingSchema.safeParse(ping.value);

  const username = await resolveUsername(client, usesApiKey, signalOptions);
  const permissions =
    username === undefined ? undefined : await loadPermissions(client, username, signalOptions);

  const has = (name: string): boolean => name in extensions;
  const info = serverInfo.success ? serverInfo.data : {};
  return ok({
    server: {
      ...(info.type === undefined ? {} : { type: info.type }),
      ...(info.serverVersion === undefined ? {} : { version: info.serverVersion }),
      openSubsonic: info.openSubsonic === true,
    },
    username,
    extensions,
    features: {
      formPost: has('formPost'),
      apiKeyAuth: has(API_KEY_EXTENSION),
      indexBasedQueue: has('indexBasedQueue'),
      transcodeOffset: has('transcodeOffset'),
      songLyrics: has('songLyrics'),
      topSongsById: has('topSongsByArtistId'),
    },
    permissions: permissions ?? { stream: true, download: false, share: false },
  });
}

type CallSignal = { readonly signal?: AbortSignal };

async function loadExtensions(
  client: SubsonicClient,
  signal: CallSignal,
): Promise<Record<string, readonly number[]>> {
  const res = await client.call('getOpenSubsonicExtensions', [], { ...signal, auth: 'none' });
  if (!res.ok) return {};
  const parsed = extensionsSchema.safeParse(res.value);
  if (!parsed.success) return {};
  return Object.fromEntries(parsed.data.openSubsonicExtensions.map((e) => [e.name, e.versions]));
}

async function resolveUsername(
  client: SubsonicClient,
  usesApiKey: boolean,
  signal: CallSignal,
): Promise<string | undefined> {
  if (!usesApiKey) return client.username;
  const res = await client.call('tokenInfo', [], signal);
  if (!res.ok) return undefined;
  const parsed = tokenInfoSchema.safeParse(res.value);
  return parsed.success ? parsed.data.tokenInfo.username : undefined;
}

async function loadPermissions(
  client: SubsonicClient,
  username: string,
  signal: CallSignal,
): Promise<ServerCapabilities['permissions'] | undefined> {
  const res = await client.call('getUser', [['username', username]], signal);
  if (!res.ok) return undefined;
  const parsed = userSchema.safeParse(res.value);
  if (!parsed.success) return undefined;
  const { streamRole, downloadRole, shareRole } = parsed.data.user;
  // Download and share need an explicit grant; streaming is only blocked by an explicit denial.
  return {
    stream: streamRole !== false,
    download: downloadRole === true,
    share: shareRole === true,
  };
}
