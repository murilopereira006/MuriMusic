import { err, ok, qualityBitrate, type AppError, type Quality, type Result } from '@murimusic/core';
import type { SubsonicClient } from '@murimusic/opensubsonic';

export interface DownloadPolicy {
  /** `downloadRole` explicitly granted (or confirmed by the operator). */
  readonly downloadAllowed: boolean;
  /** The server was explicitly confirmed to allow the stream-based fallback. */
  readonly streamFallbackAllowed: boolean;
  /** Use the stream fallback because `download` ignores format/bitrate on this server. */
  readonly useStreamFallback?: boolean;
}

export interface DownloadPlan {
  readonly endpoint: 'download' | 'stream';
  /** Ephemeral authenticated URL: keep in memory only. */
  readonly url: string;
  readonly bitrateKbps: number;
}

/** Wire contract: download uses `bitrate`, the authorized fallback uses `maxBitRate`; never raw/original. */
export function planDownload(
  client: SubsonicClient,
  trackId: string,
  quality: Quality,
  policy: DownloadPolicy,
): Result<DownloadPlan, AppError> {
  if (!policy.downloadAllowed) return err({ kind: 'permission' });
  const bitrateKbps = qualityBitrate(quality);
  if (policy.useStreamFallback === true) {
    if (!policy.streamFallbackAllowed) return err({ kind: 'permission' });
    const url = client.buildUrl('stream', [
      ['id', trackId],
      ['format', 'mp3'],
      ['maxBitRate', bitrateKbps],
    ]);
    return ok({ endpoint: 'stream', url, bitrateKbps });
  }
  const url = client.buildUrl('download', [
    ['id', trackId],
    ['format', 'mp3'],
    ['bitrate', bitrateKbps],
  ]);
  return ok({ endpoint: 'download', url, bitrateKbps });
}
