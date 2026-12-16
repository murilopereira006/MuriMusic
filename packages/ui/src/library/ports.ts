import type { AppError, Playlist, PlaylistDetail, Result } from '@murimusic/core';
import type { Album, Artist, Track } from '@murimusic/core';

/** What happened to a write. `queued` means it was saved locally and will sync on reconnect. */
export type WriteOutcome =
  | { readonly status: 'applied'; readonly playlistId?: string }
  | { readonly status: 'queued' }
  | { readonly status: 'not_applied' }
  | { readonly status: 'uncertain' };

export interface PlaylistView {
  readonly detail: PlaylistDetail;
  /** The user may rename, reorder, add and remove tracks. */
  readonly editable: boolean;
  /** Offline edits that diverged from the server and wait for a decision. */
  readonly conflict: boolean;
}

export type ConflictChoice = 'keep_mine' | 'keep_theirs' | 'keep_both';

export interface PlaylistsPort {
  list(signal?: AbortSignal): Promise<Result<readonly Playlist[], AppError>>;
  get(id: string, signal?: AbortSignal): Promise<Result<PlaylistView, AppError>>;
  create(name: string, trackIds: readonly string[]): Promise<Result<WriteOutcome, AppError>>;
  rename(id: string, name: string): Promise<Result<WriteOutcome, AppError>>;
  /** Removes entries by position (a track may appear several times). */
  removeAt(id: string, index: number): Promise<Result<WriteOutcome, AppError>>;
  add(id: string, trackIds: readonly string[]): Promise<Result<WriteOutcome, AppError>>;
  delete(id: string): Promise<Result<WriteOutcome, AppError>>;
  resolveConflict(id: string, choice: ConflictChoice): Promise<Result<WriteOutcome, AppError>>;
}

export interface StarredView {
  readonly songs: readonly Track[];
  readonly albums: readonly Album[];
  readonly artists: readonly Artist[];
}

export type FavoriteTarget = 'track' | 'album' | 'artist';

export interface FavoritesPort {
  starred(signal?: AbortSignal): Promise<Result<StarredView, AppError>>;
  set(
    target: FavoriteTarget,
    id: string,
    starred: boolean,
    /** Name shown if the change has to wait in the offline queue. */
    label: string,
  ): Promise<Result<'applied' | 'queued', AppError>>;
}
