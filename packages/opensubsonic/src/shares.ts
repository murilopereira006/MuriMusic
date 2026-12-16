import { err, ok, type AppError, type Result, compact } from '@murimusic/core';
import { z } from 'zod';
import { signalOptions } from './browsing';
import type { SubsonicClient } from './client';
import {} from './mappers';
import { parseChild } from './parse';

export const DEFAULT_SHARE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Suggested expiry for new links (the UI shows it and asks for confirmation). */
export function defaultShareExpiry(nowMs: number): number {
  return nowMs + DEFAULT_SHARE_TTL_MS;
}

export interface Share {
  readonly id: string;
  /** Link issued by the server. It never contains this app's credentials. */
  readonly url: string;
  readonly description?: string;
  readonly expiresAtMs?: number;
}

export interface CreateShareRequest {
  readonly ids: readonly string[];
  readonly description?: string;
  readonly expiresAtMs?: number;
}

const shareSchema = z.looseObject({
  id: z.string(),
  url: z.string(),
  description: z.string().optional(),
  expires: z.string().optional(),
});
const sharesSchema = z.object({
  shares: z.looseObject({ share: z.array(shareSchema).default([]) }).default({ share: [] }),
});

const AUTH_QUERY_PARAMS = ['u', 's', 't', 'p', 'apikey', 'password', 'token'];
const UNSAFE_URL: AppError = { kind: 'protocol', detail: 'unsafe_share_url' };

export class ShareApi {
  constructor(
    private readonly client: SubsonicClient,
    private readonly options: { readonly canShare: boolean },
  ) {}

  /** Creates a non-downloadable link. It is never published automatically and never retried. */
  async createShare(
    request: CreateShareRequest,
    signal?: AbortSignal,
  ): Promise<Result<Share, AppError>> {
    if (!this.options.canShare) return err({ kind: 'permission' });
    if (request.ids.length === 0) return err({ kind: 'invalid_input', field: 'ids' });
    const res = await this.client.call(
      'createShare',
      [
        ['id', request.ids],
        ['description', request.description],
        ['expires', request.expiresAtMs],
        ['downloadable', false],
      ],
      {
        method: this.client.supportsFormPost ? 'POST' : 'GET',
        idempotent: false,
        ...signalOptions(signal),
      },
    );
    if (!res.ok) return res;
    const parsed = parseChild(sharesSchema, res.value);
    if (!parsed.ok) return parsed;
    const [first] = parsed.value.shares.share;
    if (first === undefined) return err({ kind: 'protocol', detail: 'invalid_response' });
    return toShare(first);
  }

  async getShares(signal?: AbortSignal): Promise<Result<readonly Share[], AppError>> {
    const res = await this.client.call('getShares', [], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(sharesSchema, res.value);
    if (!parsed.ok) return parsed;
    const shares: Share[] = [];
    for (const dto of parsed.value.shares.share) {
      const share = toShare(dto);
      if (share.ok) shares.push(share.value);
    }
    return ok(shares);
  }

  async deleteShare(id: string, signal?: AbortSignal): Promise<Result<void, AppError>> {
    const res = await this.client.call('deleteShare', [['id', id]], signalOptions(signal));
    return res.ok ? ok(undefined) : res;
  }
}

function toShare(dto: z.infer<typeof shareSchema>): Result<Share, AppError> {
  if (!isSafeShareUrl(dto.url)) return err(UNSAFE_URL);
  const expires = dto.expires === undefined ? Number.NaN : Date.parse(dto.expires);
  return ok({
    id: dto.id,
    url: dto.url,
    ...compact({
      description: dto.description,
      expiresAtMs: Number.isNaN(expires) ? undefined : expires,
    }),
  });
}

function isSafeShareUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.username !== '' || url.password !== '') return false;
  return ![...url.searchParams.keys()].some((name) =>
    AUTH_QUERY_PARAMS.includes(name.toLowerCase()),
  );
}
