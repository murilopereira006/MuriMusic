import {
  err,
  ok,
  type Album,
  type AppError,
  type Artist,
  type Genre,
  type Page,
  type Result,
  type Track,
  compact,
} from '@murimusic/core';
import { z } from 'zod';
import { signalOptions } from './browsing';
import type { SubsonicClient } from './client';
import { albumSchema, artistSchema, songSchema } from './dto';
import { albumToAlbum, artistToArtist, songToTrack } from './mappers';
import { parseChild } from './parse';

export interface Slice {
  readonly count: number;
  readonly offset: number;
}

export interface SearchRequest {
  readonly query: string;
  readonly artists?: Slice;
  readonly albums?: Slice;
  readonly songs?: Slice;
}

export interface SearchResults {
  readonly artists: Page<Artist>;
  readonly albums: Page<Album>;
  readonly songs: Page<Track>;
}

export type CatalogKind = 'artists' | 'albums' | 'songs';

export const MIN_QUERY_LENGTH = 2;
const MAX_PAGE_SIZE = 500;
const DEFAULT_SLICES = {
  artists: { count: 20, offset: 0 },
  albums: { count: 20, offset: 0 },
  songs: { count: 50, offset: 0 },
} as const satisfies Record<CatalogKind, Slice>;
const EMPTY: Slice = { count: 0, offset: 0 };

const searchSchema = z.object({
  searchResult3: z
    .looseObject({
      artist: z.array(artistSchema).default([]),
      album: z.array(albumSchema).default([]),
      song: z.array(songSchema).default([]),
    })
    .default({ artist: [], album: [], song: [] }),
});
const genresSchema = z.object({
  genres: z
    .looseObject({
      genre: z
        .array(
          z.looseObject({
            value: z.string(),
            songCount: z.number().optional(),
            albumCount: z.number().optional(),
          }),
        )
        .default([]),
    })
    .default({ genre: [] }),
});
const songsByGenreSchema = z.object({
  songsByGenre: z.looseObject({ song: z.array(songSchema).default([]) }).default({ song: [] }),
});

export class SearchApi {
  constructor(private readonly client: SubsonicClient) {}

  /** Categorized search. Queries shorter than two characters never reach the server. */
  async search(
    request: SearchRequest,
    signal?: AbortSignal,
  ): Promise<Result<SearchResults, AppError>> {
    if (Array.from(request.query.trim()).length < MIN_QUERY_LENGTH) {
      return err({ kind: 'invalid_input', field: 'query.too_short' });
    }
    const slices = {
      artists: request.artists ?? DEFAULT_SLICES.artists,
      albums: request.albums ?? DEFAULT_SLICES.albums,
      songs: request.songs ?? DEFAULT_SLICES.songs,
    };
    return this.run(request.query.trim(), slices, signal);
  }

  /** Paginates the whole catalog of one type through an empty query (explicit browsing only). */
  async browseCatalog(
    kind: CatalogKind,
    slice: Slice,
    signal?: AbortSignal,
  ): Promise<Result<Page<Artist | Album | Track>, AppError>> {
    const slices = { artists: EMPTY, albums: EMPTY, songs: EMPTY, [kind]: slice };
    const res = await this.run('', slices, signal);
    return res.ok ? ok(res.value[kind]) : res;
  }

  async getGenres(signal?: AbortSignal): Promise<Result<readonly Genre[], AppError>> {
    const res = await this.client.call('getGenres', [], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(genresSchema, res.value);
    if (!parsed.ok) return parsed;
    return ok(
      parsed.value.genres.genre.map((g) => ({
        name: g.value,
        ...compact({ songCount: g.songCount, albumCount: g.albumCount }),
      })),
    );
  }

  async getSongsByGenre(
    genre: string,
    slice: Slice,
    signal?: AbortSignal,
  ): Promise<Result<Page<Track>, AppError>> {
    const invalid = validateSlice('songs', slice);
    if (invalid !== null) return err(invalid);
    const res = await this.client.call(
      'getSongsByGenre',
      [
        ['genre', genre],
        ['count', slice.count],
        ['offset', slice.offset],
      ],
      signalOptions(signal),
    );
    if (!res.ok) return res;
    const parsed = parseChild(songsByGenreSchema, res.value);
    if (!parsed.ok) return parsed;
    return ok(toPage(parsed.value.songsByGenre.song.map(songToTrack), slice));
  }

  private async run(
    query: string,
    slices: Record<CatalogKind, Slice>,
    signal: AbortSignal | undefined,
  ): Promise<Result<SearchResults, AppError>> {
    for (const kind of ['artists', 'albums', 'songs'] as const) {
      const invalid = validateSlice(kind, slices[kind]);
      if (invalid !== null) return err(invalid);
    }
    const res = await this.client.call(
      'search3',
      [
        ['query', query],
        ['artistCount', slices.artists.count],
        ['artistOffset', slices.artists.offset],
        ['albumCount', slices.albums.count],
        ['albumOffset', slices.albums.offset],
        ['songCount', slices.songs.count],
        ['songOffset', slices.songs.offset],
      ],
      signalOptions(signal),
    );
    if (!res.ok) return res;
    const parsed = parseChild(searchSchema, res.value);
    if (!parsed.ok) return parsed;
    const result = parsed.value.searchResult3;
    return ok({
      artists: toPage(result.artist.map(artistToArtist), slices.artists),
      albums: toPage(result.album.map(albumToAlbum), slices.albums),
      songs: toPage(result.song.map(songToTrack), slices.songs),
    });
  }
}

function validateSlice(field: string, slice: Slice): AppError | null {
  const valid =
    Number.isInteger(slice.count) &&
    Number.isInteger(slice.offset) &&
    slice.count >= 0 &&
    slice.count <= MAX_PAGE_SIZE &&
    slice.offset >= 0;
  return valid ? null : { kind: 'invalid_input', field };
}

/** A full page means there may be more; a short or empty page ends the listing (no loops). */
function toPage<T>(items: readonly T[], slice: Slice): Page<T> {
  const full = slice.count > 0 && items.length >= slice.count;
  return { items, nextOffset: full ? slice.offset + items.length : null };
}
