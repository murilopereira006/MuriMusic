import {
  applyPlaylistEdit,
  canEditPlaylist,
  err,
  ok,
  sameSequence,
  type AppError,
  type Playlist,
  type PlaylistDetail,
  type PlaylistSnapshot,
  type PlaylistTrackEdit,
  type Result,
} from '@murimusic/core';
import { z } from 'zod';
import { signalOptions } from './browsing';
import type { SubsonicClient } from './client';
import { playlistSchema, playlistWithEntriesSchema } from './dto';
import { playlistToPlaylist, songToTrack } from './mappers';
import { parseChild } from './parse';

export interface CreatePlaylistRequest {
  readonly name: string;
  readonly songIds?: readonly string[];
}

export type CreatePlaylistOutcome =
  | { readonly status: 'created'; readonly playlist: Playlist; readonly privateConfirmed: boolean }
  /** The request may or may not have reached the server and it could not be reconciled. */
  | { readonly status: 'uncertain' };

export interface PlaylistEdit extends PlaylistTrackEdit {
  readonly rename?: string;
  readonly comment?: string;
  readonly public?: boolean;
}

export type EditOutcome =
  | { readonly status: 'applied'; readonly trackIds: readonly string[] }
  /** The server demonstrably did not apply the change; the caller may try again. */
  | { readonly status: 'not_applied' }
  /** The reply was lost and the remote state cannot be explained: never retried blindly. */
  | { readonly status: 'uncertain' }
  /** The remote track sequence differs from the snapshot the edit was prepared against. */
  | { readonly status: 'conflict'; readonly remote: PlaylistDetail };

export type DeleteOutcome =
  | { readonly status: 'deleted' }
  | { readonly status: 'not_applied' }
  | { readonly status: 'uncertain' };

const playlistsSchema = z.object({
  playlists: z
    .looseObject({ playlist: z.array(playlistSchema).default([]) })
    .default({ playlist: [] }),
});

export class PlaylistApi {
  constructor(
    private readonly client: SubsonicClient,
    private readonly accountUsername: string,
  ) {}

  async getPlaylists(signal?: AbortSignal): Promise<Result<readonly Playlist[], AppError>> {
    const res = await this.client.call('getPlaylists', [], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(playlistsSchema, res.value);
    return parsed.ok ? ok(parsed.value.playlists.playlist.map(playlistToPlaylist)) : parsed;
  }

  async getPlaylist(id: string, signal?: AbortSignal): Promise<Result<PlaylistDetail, AppError>> {
    const res = await this.client.call('getPlaylist', [['id', id]], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(z.object({ playlist: playlistWithEntriesSchema }), res.value);
    if (!parsed.ok) return parsed;
    const { entry, validUntil, ...rest } = parsed.value.playlist;
    return ok({
      playlist: playlistToPlaylist(rest),
      tracks: entry.map(songToTrack),
      ...(validUntil === undefined ? {} : { validUntil }),
    });
  }

  /**
   * Creates a private playlist. Mutations are never retried blindly: when the reply is lost the
   * playlist list is compared with the one taken before, and an unresolvable case is `uncertain`.
   */
  async createPlaylist(
    request: CreatePlaylistRequest,
    signal?: AbortSignal,
  ): Promise<Result<CreatePlaylistOutcome, AppError>> {
    const name = request.name.trim();
    if (name === '') return err({ kind: 'invalid_input', field: 'name' });

    const before = await this.getPlaylists(signal);
    const knownIds = before.ok ? new Set(before.value.map((p) => p.id)) : null;

    const res = await this.client.call(
      'createPlaylist',
      [
        ['name', name],
        ['songId', request.songIds ?? []],
      ],
      {
        method: this.client.supportsFormPost ? 'POST' : 'GET',
        idempotent: false,
        ...signalOptions(signal),
      },
    );

    let created: Playlist | null = null;
    if (res.ok) {
      const parsed = parseChild(z.object({ playlist: playlistSchema.optional() }), res.value);
      if (parsed.ok && parsed.value.playlist !== undefined)
        created = playlistToPlaylist(parsed.value.playlist);
    } else if (!isOutcomeUnknown(res.error)) {
      return res;
    }
    created ??= await this.reconcile(name, knownIds, signal);
    if (created === null) return ok({ status: 'uncertain' });

    return ok({
      status: 'created',
      playlist: created,
      privateConfirmed: await this.ensurePrivate(created, signal),
    });
  }

  /**
   * Edits an owned playlist. The playlist is re-fetched first so indices refer to the current
   * snapshot; when a `base` snapshot is given and the remote sequence differs, nothing is sent.
   */
  async editPlaylist(
    id: string,
    edit: PlaylistEdit,
    options: { readonly base?: PlaylistSnapshot; readonly signal?: AbortSignal } = {},
  ): Promise<Result<EditOutcome, AppError>> {
    const current = await this.fetchEditable(id, options.signal);
    if (!current.ok) return current;
    const remote = current.value;
    const remoteIds = remote.tracks.map((t) => t.id);
    if (options.base !== undefined && !sameSequence(options.base.trackIds, remoteIds)) {
      return ok({ status: 'conflict', remote });
    }
    const removeIndices = [...new Set(edit.removeIndices ?? [])]
      .filter((i) => Number.isInteger(i) && i >= 0 && i < remoteIds.length)
      .sort((a, b) => a - b);
    const addSongIds = edit.addSongIds ?? [];
    const res = await this.client.call(
      'updatePlaylist',
      [
        ['playlistId', id],
        ['name', edit.rename],
        ['comment', edit.comment],
        ['public', edit.public],
        ['songIndexToRemove', removeIndices],
        ['songIdToAdd', addSongIds],
      ],
      { method: this.mutationMethod(), idempotent: false, ...signalOptions(options.signal) },
    );
    const expected = {
      trackIds: applyPlaylistEdit(remoteIds, { removeIndices, addSongIds }),
      name: edit.rename ?? remote.playlist.name,
      public: edit.public ?? remote.playlist.public,
    };
    return this.settle(res, id, remote, expected, options.signal);
  }

  /** Replaces the whole ordered list (reorder). Empty lists are emptied through index removal. */
  async replaceTracks(
    id: string,
    trackIds: readonly string[],
    signal?: AbortSignal,
  ): Promise<Result<EditOutcome, AppError>> {
    if (trackIds.length === 0) {
      const current = await this.fetchEditable(id, signal);
      if (!current.ok) return current;
      const all = current.value.tracks.map((_, index) => index);
      return this.editPlaylist(id, { removeIndices: all }, signalOptions(signal));
    }
    const current = await this.fetchEditable(id, signal);
    if (!current.ok) return current;
    const remote = current.value;
    const res = await this.client.call(
      'createPlaylist',
      [
        ['playlistId', id],
        ['songId', trackIds],
      ],
      { method: this.mutationMethod(), idempotent: false, ...signalOptions(signal) },
    );
    const expected = { trackIds, name: remote.playlist.name, public: remote.playlist.public };
    return this.settle(res, id, remote, expected, signal);
  }

  async deletePlaylist(id: string, signal?: AbortSignal): Promise<Result<DeleteOutcome, AppError>> {
    const current = await this.fetchEditable(id, signal);
    if (!current.ok) return current;
    const res = await this.client.call('deletePlaylist', [['id', id]], {
      method: this.mutationMethod(),
      idempotent: false,
      ...signalOptions(signal),
    });
    if (res.ok) return ok({ status: 'deleted' });
    if (!isOutcomeUnknown(res.error)) return res;
    const listing = await this.getPlaylists(signal);
    if (!listing.ok) return ok({ status: 'uncertain' });
    return ok({ status: listing.value.some((p) => p.id === id) ? 'not_applied' : 'deleted' });
  }

  private mutationMethod(): 'GET' | 'POST' {
    return this.client.supportsFormPost ? 'POST' : 'GET';
  }

  private async fetchEditable(
    id: string,
    signal?: AbortSignal,
  ): Promise<Result<PlaylistDetail, AppError>> {
    const current = await this.getPlaylist(id, signal);
    if (!current.ok) return current;
    return canEditPlaylist(current.value.playlist, this.accountUsername)
      ? current
      : err({ kind: 'permission' });
  }

  /** Turns a mutation reply (or a lost one) into a definite, reconciled outcome. */
  private async settle(
    res: Result<unknown, AppError>,
    id: string,
    before: PlaylistDetail,
    expected: {
      readonly trackIds: readonly string[];
      readonly name: string;
      readonly public: boolean | undefined;
    },
    signal?: AbortSignal,
  ): Promise<Result<EditOutcome, AppError>> {
    if (res.ok) return ok({ status: 'applied', trackIds: expected.trackIds });
    if (!isOutcomeUnknown(res.error)) return res;
    const after = await this.getPlaylist(id, signal);
    if (!after.ok) return ok({ status: 'uncertain' });
    const afterIds = after.value.tracks.map((t) => t.id);
    const matches = (
      ids: readonly string[],
      name: string,
      visibility: boolean | undefined,
    ): boolean =>
      sameSequence(afterIds, ids) &&
      after.value.playlist.name === name &&
      after.value.playlist.public === visibility;
    if (matches(expected.trackIds, expected.name, expected.public)) {
      return ok({ status: 'applied', trackIds: expected.trackIds });
    }
    const untouched = matches(
      before.tracks.map((t) => t.id),
      before.playlist.name,
      before.playlist.public,
    );
    return ok({ status: untouched ? 'not_applied' : 'uncertain' });
  }

  private async reconcile(
    name: string,
    knownIds: Set<string> | null,
    signal?: AbortSignal,
  ): Promise<Playlist | null> {
    if (knownIds === null) return null;
    const after = await this.getPlaylists(signal);
    if (!after.ok) return null;
    const fresh = after.value.filter((p) => !knownIds.has(p.id) && p.name === name);
    return fresh.length === 1 ? (fresh[0] ?? null) : null;
  }

  /** Playlists are private by default; anything not confirmed private is forced and verified. */
  private async ensurePrivate(playlist: Playlist, signal?: AbortSignal): Promise<boolean> {
    if (playlist.public === false) return true;
    const update = await this.client.call(
      'updatePlaylist',
      [
        ['playlistId', playlist.id],
        ['public', false],
      ],
      {
        method: this.client.supportsFormPost ? 'POST' : 'GET',
        idempotent: true,
        ...signalOptions(signal),
      },
    );
    if (!update.ok) return false;
    const verified = await this.getPlaylist(playlist.id, signal);
    return verified.ok && verified.value.playlist.public === false;
  }
}

/** After these errors a mutation may already have been applied on the server. */
function isOutcomeUnknown(error: AppError): boolean {
  return error.kind === 'network' || error.kind === 'timeout' || error.kind === 'server';
}
