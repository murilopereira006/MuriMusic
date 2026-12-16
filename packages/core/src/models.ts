export type Id = string;
export type Quality = 'economical' | 'normal' | 'high';
export type Repeat = 'off' | 'track' | 'queue';

export interface AccountScope {
  readonly serverId: string;
  readonly accountId: string;
}

export const QUALITY_BITRATE_KBPS = {
  economical: 96,
  normal: 128,
  high: 256,
} as const satisfies Record<Quality, number>;
export const DEFAULT_DOWNLOAD_QUALITY: Quality = 'normal';

export function qualityBitrate(quality: Quality): number {
  return QUALITY_BITRATE_KBPS[quality];
}

/** Stable, collision free key for an account scope (JSON encoding avoids delimiter ambiguity). */
export function scopeKey(scope: AccountScope): string {
  return JSON.stringify([scope.serverId, scope.accountId]);
}

export interface Track {
  readonly id: Id;
  readonly title: string;
  readonly artist: string;
  readonly album?: string;
  readonly albumId?: Id;
  readonly artistId?: Id;
  readonly coverArt?: Id;
  readonly durationMs?: number;
  readonly bitrateKbps?: number;
  readonly contentType?: string;
  readonly trackNumber?: number;
  readonly discNumber?: number;
  readonly genre?: string;
}

export interface Album {
  readonly id: Id;
  readonly name: string;
  readonly artist: string;
  readonly artistId?: Id;
  readonly year?: number;
  readonly coverArt?: Id;
  readonly songCount?: number;
  readonly durationMs?: number;
  readonly genre?: string;
}

export interface Artist {
  readonly id: Id;
  readonly name: string;
  readonly coverArt?: Id;
  readonly albumCount?: number;
}

export interface Playlist {
  readonly id: Id;
  readonly name: string;
  readonly owner?: string;
  readonly public?: boolean;
  readonly readonly?: boolean;
  readonly songCount?: number;
  readonly changed?: string;
  readonly coverArt?: Id;
}

export interface QueueEntry {
  /** Unique per queue occurrence; the same track may legitimately appear many times. */
  readonly entryId: string;
  readonly track: Track;
}

export type AudioSource =
  | { readonly kind: 'file'; readonly uri: string }
  | { readonly kind: 'remote'; readonly uri: string };

export type PlaybackStatus =
  'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error';

export interface PlaybackState {
  readonly queue: readonly QueueEntry[];
  readonly currentEntryId: string | null;
  readonly positionMs: number;
  readonly durationMs: number | null;
  readonly status: PlaybackStatus;
  readonly shuffle: boolean;
  readonly repeat: Repeat;
  readonly revision: number;
}

export interface Genre {
  readonly name: string;
  readonly songCount?: number;
  readonly albumCount?: number;
}

/** A page of results. `nextOffset` is null when the end was reached (short or empty page). */
export interface Page<T> {
  readonly items: readonly T[];
  readonly nextOffset: number | null;
}

export interface LyricLine {
  /** Start of the line in milliseconds; absent for unsynchronized lyrics. */
  readonly startMs?: number;
  readonly text: string;
}

export interface Lyrics {
  readonly synced: boolean;
  readonly lang: string;
  readonly lines: readonly LyricLine[];
}

export interface PlaylistDetail {
  readonly playlist: Playlist;
  /** Entries in server order. The same track may appear several times (duplicates are legitimate). */
  readonly tracks: readonly Track[];
  readonly validUntil?: string;
}

/**
 * A playlist is editable only when it is not read-only and its owner is known and is the current
 * account. Ownership is never inferred from the playlist name.
 */
export function canEditPlaylist(playlist: Playlist, accountUsername: string): boolean {
  if (playlist.readonly === true) return false;
  return playlist.owner !== undefined && playlist.owner === accountUsername;
}
