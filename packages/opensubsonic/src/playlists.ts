import {
  err,
  ok,
  type AppError,
  type Playlist,
  type PlaylistDetail,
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

const playlistsSchema = z.object({
  playlists: z
    .looseObject({ playlist: z.array(playlistSchema).default([]) })
    .default({ playlist: [] }),
});

export class PlaylistApi {
  constructor(private readonly client: SubsonicClient) {}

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
