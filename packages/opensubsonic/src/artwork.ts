import { err, ok, Semaphore, type AppError, type Result } from '@murimusic/core';
import type { SubsonicClient } from './client';
import { mapApiError } from './envelope';
import { mapHttpStatus } from './http-errors';
import { readLimited } from './stream-utils';
import type { BinaryTransport } from './transport';

export interface CoverArt {
  readonly bytes: Uint8Array;
  readonly mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
}

export interface ArtworkOptions {
  readonly maxBytes?: number;
  readonly maxConcurrent?: number;
  readonly timeoutMs?: number;
}

const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_CONCURRENCY = 4;
const DEFAULT_TIMEOUT_MS = 15_000;
const ERROR_DOC_LIMIT = 64 * 1024;

export class ArtworkApi {
  private readonly limiter: Semaphore;
  private readonly maxBytes: number;
  private readonly timeoutMs: number;

  constructor(
    private readonly client: SubsonicClient,
    private readonly transport: BinaryTransport,
    options: ArtworkOptions = {},
  ) {
    this.limiter = new Semaphore(options.maxConcurrent ?? DEFAULT_CONCURRENCY);
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** `coverArt` ids are opaque: they are never derived from song or album ids. */
  fetchCoverArt(
    coverArtId: string,
    options: { readonly size?: number; readonly signal?: AbortSignal } = {},
  ): Promise<Result<CoverArt, AppError>> {
    return this.limiter.run(async () => {
      const url = this.client.buildUrl('getCoverArt', [
        ['id', coverArtId],
        ['size', options.size],
        ['square', true],
      ]);
      const response = await this.transport.open({
        url,
        timeoutMs: this.timeoutMs,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
      if (!response.ok) return response;
      const { status, body } = response.value;
      if (status === 404) return err({ kind: 'not_found' });
      if (status !== 200)
        return err(
          mapHttpStatus(status, 'getCoverArt', response.value.headers['retry-after'], Date.now()),
        );

      const bytes = await readLimited(body, this.maxBytes);
      if (!bytes.ok) {
        return bytes.error.kind === 'protocol' &&
          bytes.error.detail === 'too_large' &&
          looksLikeErrorDocument(response.value.headers['content-type'])
          ? err({ kind: 'protocol', detail: 'not_an_image' })
          : bytes;
      }
      const mime = sniffImage(bytes.value);
      if (mime !== null) return ok({ bytes: bytes.value, mime });
      return err(describeNonImage(bytes.value.slice(0, ERROR_DOC_LIMIT)));
    });
  }
}

function looksLikeErrorDocument(contentType: string | undefined): boolean {
  return contentType !== undefined && /xml|json|text/i.test(contentType);
}

export function sniffImage(bytes: Uint8Array): CoverArt['mime'] | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  )
    return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  )
    return 'image/gif';
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/** A binary endpoint may answer HTTP 200 with a Subsonic error document (XML or JSON). */
function describeNonImage(bytes: Uint8Array): AppError {
  const text = new TextDecoder().decode(bytes);
  const xml = /status="failed"[\s\S]*?<error[^>]*\bcode="(\d+)"/.exec(text);
  if (xml?.[1] !== undefined) return mapApiError(Number(xml[1]));
  try {
    const json = JSON.parse(text) as {
      'subsonic-response'?: { status?: string; error?: { code?: number } };
    };
    const response = json['subsonic-response'];
    if (response?.status === 'failed' && typeof response.error?.code === 'number')
      return mapApiError(response.error.code);
  } catch {
    // not JSON: fall through
  }
  return { kind: 'protocol', detail: 'not_an_image' };
}
