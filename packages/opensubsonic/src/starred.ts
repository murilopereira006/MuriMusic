import {
  err,
  ok,
  type Album,
  type AppError,
  type Artist,
  type Result,
  type Track,
} from '@murimusic/core';
import { z } from 'zod';
import { signalOptions } from './browsing';
import type { SubsonicClient } from './client';
import { albumSchema, artistSchema, songSchema } from './dto';
import { albumToAlbum, artistToArtist, songToTrack } from './mappers';
import { parseChild } from './parse';

export interface StarTargets {
  readonly trackIds?: readonly string[];
  readonly albumIds?: readonly string[];
  readonly artistIds?: readonly string[];
}

export interface StarredMedia {
  readonly artists: readonly Artist[];
  readonly albums: readonly Album[];
  readonly songs: readonly Track[];
}

const starredSchema = z.object({
  starred2: z
    .looseObject({
      artist: z.array(artistSchema).default([]),
      album: z.array(albumSchema).default([]),
      song: z.array(songSchema).default([]),
    })
    .default({ artist: [], album: [], song: [] }),
});

export class StarredApi {
  constructor(private readonly client: SubsonicClient) {}

  star(targets: StarTargets, signal?: AbortSignal): Promise<Result<void, AppError>> {
    return this.mutate('star', targets, signal);
  }

  unstar(targets: StarTargets, signal?: AbortSignal): Promise<Result<void, AppError>> {
    return this.mutate('unstar', targets, signal);
  }

  async getStarred(signal?: AbortSignal): Promise<Result<StarredMedia, AppError>> {
    const res = await this.client.call('getStarred2', [], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(starredSchema, res.value);
    if (!parsed.ok) return parsed;
    const starred = parsed.value.starred2;
    return ok({
      artists: starred.artist.map(artistToArtist),
      albums: starred.album.map(albumToAlbum),
      songs: starred.song.map(songToTrack),
    });
  }

  /** Starring states a desired end state, so the call is idempotent and safe to retry. */
  private async mutate(
    endpoint: 'star' | 'unstar',
    targets: StarTargets,
    signal?: AbortSignal,
  ): Promise<Result<void, AppError>> {
    const { trackIds = [], albumIds = [], artistIds = [] } = targets;
    if (trackIds.length + albumIds.length + artistIds.length === 0)
      return err({ kind: 'invalid_input', field: 'ids' });
    const res = await this.client.call(
      endpoint,
      [
        ['id', trackIds],
        ['albumId', albumIds],
        ['artistId', artistIds],
      ],
      { idempotent: true, ...signalOptions(signal) },
    );
    return res.ok ? ok(undefined) : res;
  }
}
