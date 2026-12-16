import { err, ok, type AppError, type Result } from '@murimusic/core';
import type { PlaylistApi, ScrobbleApi, StarredApi } from '@murimusic/opensubsonic';
import type { PlaylistState } from './drafts';
import type { FavoriteTarget } from './journal';
import type { SyncRemote } from './reconcile';

/** The slices of the OpenSubsonic API classes the reconciler needs. */
export interface RemoteApis {
  readonly starred: Pick<StarredApi, 'star' | 'unstar'>;
  readonly scrobble: Pick<ScrobbleApi, 'submit'>;
  readonly playlists: Pick<
    PlaylistApi,
    'getPlaylist' | 'createPlaylist' | 'editPlaylist' | 'replaceTracks'
  >;
}

export class OpenSubsonicSyncRemote implements SyncRemote {
  constructor(private readonly apis: RemoteApis) {}

  setFavorite(
    target: FavoriteTarget,
    id: string,
    starred: boolean,
  ): Promise<Result<void, AppError>> {
    const targets =
      target === 'track'
        ? { trackIds: [id] }
        : target === 'album'
          ? { albumIds: [id] }
          : { artistIds: [id] };
    return starred ? this.apis.starred.star(targets) : this.apis.starred.unstar(targets);
  }

  async submitScrobble(
    trackId: string,
    listenedAtMs: number,
  ): Promise<Result<'sent' | 'uncertain', AppError>> {
    const result = await this.apis.scrobble.submit(trackId, listenedAtMs);
    return result.ok ? ok(result.value.status) : result;
  }

  async fetchPlaylist(id: string): Promise<Result<PlaylistState, AppError>> {
    const result = await this.apis.playlists.getPlaylist(id);
    if (!result.ok) return result;
    const { playlist, tracks } = result.value;
    return ok({
      name: playlist.name,
      trackIds: tracks.map((t) => t.id),
      changed: playlist.changed,
    });
  }

  /** Tracks are replaced first; a rename follows only once the tracks were applied. */
  async replacePlaylist(
    id: string,
    change: { readonly name?: string; readonly trackIds: readonly string[] },
  ): Promise<Result<'applied' | 'not_applied' | 'uncertain' | 'conflict', AppError>> {
    const replaced = await this.apis.playlists.replaceTracks(id, change.trackIds);
    if (!replaced.ok) return replaced;
    if (replaced.value.status !== 'applied') return ok(replaced.value.status);
    if (change.name === undefined) return ok('applied');
    const renamed = await this.apis.playlists.editPlaylist(id, { rename: change.name });
    return renamed.ok ? ok(renamed.value.status) : err(renamed.error);
  }

  async createPlaylist(
    name: string,
    trackIds: readonly string[],
  ): Promise<Result<'created' | 'uncertain', AppError>> {
    const result = await this.apis.playlists.createPlaylist({ name, songIds: trackIds });
    return result.ok ? ok(result.value.status) : result;
  }
}
