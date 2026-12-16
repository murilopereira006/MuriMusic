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
import type { SubsonicClient } from './client';
import { albumWithSongsSchema, artistsSchema, artistWithAlbumsSchema, songSchema } from './dto';
import { albumToAlbum, artistToArtist, songToTrack } from './mappers';
import { parseChild } from './parse';

export interface ArtistGroup {
  readonly name: string;
  readonly artists: readonly Artist[];
}

export interface Disc {
  readonly number: number;
  readonly tracks: readonly Track[];
}

export interface AlbumDetail {
  readonly album: Album;
  /** Tracks in the order sent by the server. */
  readonly tracks: readonly Track[];
  /** Same tracks grouped by disc (ascending), original order preserved inside a disc. */
  readonly discs: readonly Disc[];
}

export interface ArtistDetail {
  readonly artist: Artist;
  readonly albums: readonly Album[];
}

const DEFAULT_DISC = 1;

export class BrowsingApi {
  constructor(private readonly client: SubsonicClient) {}

  async getArtists(signal?: AbortSignal): Promise<Result<readonly ArtistGroup[], AppError>> {
    const res = await this.client.call('getArtists', [], signalOptions(signal));
    // A library without content answers error 70 for this listing only: that means "empty".
    if (!res.ok) return res.error.kind === 'not_found' ? ok([]) : res;
    const parsed = parseChild(artistsSchema, res.value);
    if (!parsed.ok) return parsed;
    return ok(
      parsed.value.artists.index.map((group) => ({
        name: group.name,
        artists: group.artist.map(artistToArtist),
      })),
    );
  }

  async getArtist(id: string, signal?: AbortSignal): Promise<Result<ArtistDetail, AppError>> {
    const res = await this.client.call('getArtist', [['id', id]], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(z.object({ artist: artistWithAlbumsSchema }), res.value);
    if (!parsed.ok) return parsed;
    const { album, ...artist } = parsed.value.artist;
    return ok({ artist: artistToArtist(artist), albums: album.map(albumToAlbum) });
  }

  async getAlbum(id: string, signal?: AbortSignal): Promise<Result<AlbumDetail, AppError>> {
    const res = await this.client.call('getAlbum', [['id', id]], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(z.object({ album: albumWithSongsSchema }), res.value);
    if (!parsed.ok) return parsed;
    const { song, ...album } = parsed.value.album;
    const tracks = song.map(songToTrack);
    return ok({ album: albumToAlbum(album), tracks, discs: groupByDisc(tracks) });
  }

  async getSong(id: string, signal?: AbortSignal): Promise<Result<Track, AppError>> {
    const res = await this.client.call('getSong', [['id', id]], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(z.object({ song: songSchema }), res.value);
    return parsed.ok ? ok(songToTrack(parsed.value.song)) : err(parsed.error);
  }
}

export function groupByDisc(tracks: readonly Track[]): Disc[] {
  const byDisc = new Map<number, Track[]>();
  for (const track of tracks) {
    const number = track.discNumber ?? DEFAULT_DISC;
    byDisc.set(number, [...(byDisc.get(number) ?? []), track]);
  }
  return [...byDisc.entries()]
    .sort(([a], [b]) => a - b)
    .map(([number, list]) => ({ number, tracks: list }));
}

export function signalOptions(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal === undefined ? {} : { signal };
}
