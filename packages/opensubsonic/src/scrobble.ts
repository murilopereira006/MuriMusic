import { err, ok, type AppError, type Result } from '@murimusic/core';
import { signalOptions } from './browsing';
import type { SubsonicClient } from './client';

export type ScrobbleOutcome =
  | { readonly status: 'sent' }
  /** The reply was lost: the server may have counted it. The journal must reconcile, never resend blindly. */
  | { readonly status: 'uncertain' };

/**
 * Classic scrobbling only (no reportPlayback), so counts are never doubled. `scrobble` never
 * proves that a track id exists and is never retried automatically.
 */
export class ScrobbleApi {
  constructor(private readonly client: SubsonicClient) {}

  /** `submission=false`: now playing, sent when an online playback starts. */
  nowPlaying(trackId: string, signal?: AbortSignal): Promise<Result<ScrobbleOutcome, AppError>> {
    return this.send(
      [
        ['id', trackId],
        ['submission', false],
      ],
      signal,
    );
  }

  /** `submission=true` with the original listening time (epoch ms). */
  async submit(
    trackId: string,
    listenedAtMs: number,
    signal?: AbortSignal,
  ): Promise<Result<ScrobbleOutcome, AppError>> {
    if (!Number.isInteger(listenedAtMs) || listenedAtMs < 0)
      return err({ kind: 'invalid_input', field: 'time' });
    return this.send(
      [
        ['id', trackId],
        ['time', listenedAtMs],
        ['submission', true],
      ],
      signal,
    );
  }

  private async send(
    params: readonly (readonly [string, string | number | boolean])[],
    signal?: AbortSignal,
  ): Promise<Result<ScrobbleOutcome, AppError>> {
    const res = await this.client.call('scrobble', params, {
      idempotent: false,
      ...signalOptions(signal),
    });
    if (res.ok) return ok({ status: 'sent' });
    const unknown =
      res.error.kind === 'network' || res.error.kind === 'timeout' || res.error.kind === 'server';
    return unknown ? ok({ status: 'uncertain' }) : res;
  }
}
