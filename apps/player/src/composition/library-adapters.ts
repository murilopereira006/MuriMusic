import { canEditPlaylist, err, ok, type AppError, type Result } from '@murimusic/core';
import type {
  ConflictChoice,
  FavoritesPort,
  PlaylistsPort,
  PlaylistView,
  SharePort,
  SystemSharePort,
  WriteOutcome,
} from '@murimusic/ui';
import type { ApiSet } from './api-provider';
import type { ApiSource } from './catalog-adapter';

type Outcome = Result<WriteOutcome, AppError>;

/** Maps the API outcomes to what the UI shows. A conflict means nothing was sent. */
function fromEdit(result: Result<{ status: string }, AppError>, playlistId?: string): Outcome {
  if (!result.ok) return result;
  switch (result.value.status) {
    case 'applied':
    case 'created':
    case 'deleted':
      return ok(
        playlistId === undefined ? { status: 'applied' } : { status: 'applied', playlistId },
      );
    case 'uncertain':
      return ok({ status: 'uncertain' });
    default:
      return ok({ status: 'not_applied' });
  }
}

export interface PlaylistOfflineQueue {
  /** True when the session is offline (writes are queued instead of sent). */
  readonly isOffline: () => boolean;
  createDraft(name: string, trackIds: readonly string[]): Promise<void>;
  hasConflict(playlistId: string): boolean;
  resolve(playlistId: string, choice: ConflictChoice): Promise<Result<void, AppError>>;
  queueEdit(
    playlistId: string,
    edit: { rename?: string; removeIndex?: number; addTrackIds?: readonly string[] },
    base: { readonly name: string; readonly trackIds: readonly string[] },
  ): Promise<void>;
}

/** Adapts the playlist API (and the offline draft queue when available) to the UI port. */
export function createPlaylistsPort(
  source: ApiSource,
  queue?: PlaylistOfflineQueue,
): PlaylistsPort {
  // Last known server order per playlist: edits are prepared against it so a concurrent change
  // surfaces as a conflict instead of silently removing the wrong entry.
  const snapshots = new Map<string, { name: string; trackIds: readonly string[] }>();

  const withApis = async <T>(
    action: (apis: ApiSet) => Promise<Result<T, AppError>>,
  ): Promise<Result<T, AppError>> => {
    const apis = await source.get();
    return apis.ok ? action(apis.value) : apis;
  };
  const queued = (): Result<WriteOutcome, AppError> => ok({ status: 'queued' });

  return {
    list: (signal) => withApis((a) => a.playlists.getPlaylists(signal)),
    async get(id, signal) {
      const loaded = await withApis(async (a) => {
        const detail = await a.playlists.getPlaylist(id, signal);
        if (!detail.ok) return detail;
        snapshots.set(id, {
          name: detail.value.playlist.name,
          trackIds: detail.value.tracks.map((t) => t.id),
        });
        const view: PlaylistView = {
          detail: detail.value,
          editable: canEditPlaylist(detail.value.playlist, a.username),
          conflict: queue?.hasConflict(id) === true,
        };
        return ok(view);
      });
      return loaded;
    },
    async create(name, trackIds) {
      if (queue?.isOffline() === true) {
        await queue.createDraft(name, trackIds);
        return queued();
      }
      return withApis(async (a) => {
        const created = await a.playlists.createPlaylist({ name, songIds: trackIds });
        if (!created.ok) return created;
        return created.value.status === 'created'
          ? ok<WriteOutcome>({ status: 'applied', playlistId: created.value.playlist.id })
          : ok<WriteOutcome>({ status: 'uncertain' });
      });
    },
    async rename(id, name) {
      const base = snapshots.get(id) ?? { name: '', trackIds: [] };
      if (queue?.isOffline() === true) {
        await queue.queueEdit(id, { rename: name }, base);
        return queued();
      }
      return withApis(async (a) => fromEdit(await a.playlists.editPlaylist(id, { rename: name })));
    },
    async removeAt(id, index) {
      const base = snapshots.get(id) ?? { name: '', trackIds: [] };
      if (queue?.isOffline() === true) {
        await queue.queueEdit(id, { removeIndex: index }, base);
        return queued();
      }
      return withApis(async (a) =>
        fromEdit(
          await a.playlists.editPlaylist(
            id,
            { removeIndices: [index] },
            { base: { playlistId: id, trackIds: base.trackIds } },
          ),
        ),
      );
    },
    async add(id, trackIds) {
      const base = snapshots.get(id) ?? { name: '', trackIds: [] };
      if (queue?.isOffline() === true) {
        await queue.queueEdit(id, { addTrackIds: trackIds }, base);
        return queued();
      }
      return withApis(async (a) =>
        fromEdit(await a.playlists.editPlaylist(id, { addSongIds: trackIds })),
      );
    },
    delete: (id) =>
      withApis(async (a) => {
        if (queue?.isOffline() === true) return err({ kind: 'network' });
        return fromEdit(await a.playlists.deletePlaylist(id));
      }),
    async resolveConflict(id, choice) {
      if (queue === undefined) return err({ kind: 'unsupported', feature: 'playlist_conflicts' });
      const resolved = await queue.resolve(id, choice);
      return resolved.ok ? ok({ status: 'applied' }) : resolved;
    },
  };
}

export interface FavoritesOfflineQueue {
  readonly isOffline: () => boolean;
  record(
    target: 'track' | 'album' | 'artist',
    id: string,
    starred: boolean,
    label: string,
  ): Promise<void>;
}

export function createFavoritesPort(
  source: ApiSource,
  queue?: FavoritesOfflineQueue,
): FavoritesPort {
  return {
    async starred(signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      const media = await apis.value.starred.getStarred(signal);
      return media.ok
        ? ok({ songs: media.value.songs, albums: media.value.albums, artists: media.value.artists })
        : media;
    },
    async set(target, id, starred, label) {
      if (queue?.isOffline() === true) {
        await queue.record(target, id, starred, label);
        return ok('queued');
      }
      const apis = await source.get();
      if (!apis.ok) return apis;
      const targets =
        target === 'track'
          ? { trackIds: [id] }
          : target === 'album'
            ? { albumIds: [id] }
            : { artistIds: [id] };
      const done = starred
        ? await apis.value.starred.star(targets)
        : await apis.value.starred.unstar(targets);
      return done.ok ? ok('applied') : done;
    },
  };
}

export function createSharePort(source: ApiSource): SharePort {
  return {
    async create(request) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      const created = await apis.value.shares.createShare({
        ids: request.ids,
        ...(request.description === undefined ? {} : { description: request.description }),
        expiresAtMs: request.expiresAtMs,
      });
      return created.ok
        ? ok({ url: created.value.url, expiresAtMs: created.value.expiresAtMs })
        : created;
    },
  };
}

/** Clipboard and share sheet through standard web APIs (WebView and desktop webview alike). */
export function createSystemShare(
  nav: Pick<Navigator, 'clipboard'> & Partial<Pick<Navigator, 'share'>> = globalThis.navigator,
): SystemSharePort {
  return {
    canShare: typeof nav.share === 'function',
    async share(url, title) {
      try {
        await nav.share?.({ url, title });
      } catch {
        // The user closing the sheet is not an error.
      }
    },
    async copy(text) {
      try {
        await nav.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
  };
}
