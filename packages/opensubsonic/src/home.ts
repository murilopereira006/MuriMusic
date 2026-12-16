import {
  err,
  ok,
  type Album,
  type AppError,
  type Artist,
  type Page,
  type Result,
  type Track,
} from '@murimusic/core';
import { z } from 'zod';
import { signalOptions } from './browsing';
import type { SubsonicClient } from './client';
import { albumSchema, artistSchema, songSchema } from './dto';
import { albumToAlbum, artistToArtist, songToTrack } from './mappers';
import { parseChild } from './parse';

export type AlbumListType =
  | 'newest'
  | 'recent'
  | 'frequent'
  | 'random'
  | 'alphabeticalByName'
  | 'alphabeticalByArtist'
  | 'starred'
  | 'byGenre'
  | 'byYear';

export interface AlbumListOptions {
  readonly size?: number;
  readonly offset?: number;
  readonly genre?: string;
  readonly fromYear?: number;
  readonly toYear?: number;
}

type Section = Result<readonly Album[], AppError>;

export interface HomeSections {
  readonly recent: Section;
  readonly frequent: Section;
  readonly newest: Section;
  readonly starred: Section;
  /** Random albums, only loaded when there is no listening history. */
  readonly discover: Section;
}

export interface ArtistInfo {
  readonly biography: string;
  readonly similarArtists: readonly Artist[];
}

const DEFAULT_SIZE = 50;
const MAX_SIZE = 500;
const HOME_SECTION_SIZE = 20;

const albumListSchema = z.object({
  albumList2: z.looseObject({ album: z.array(albumSchema).default([]) }).default({ album: [] }),
});
const songListSchema = (key: string) =>
  z.object({
    [key]: z.looseObject({ song: z.array(songSchema).default([]) }).default({ song: [] }),
  });
const artistInfoSchema = z.object({
  artistInfo2: z
    .looseObject({
      biography: z.string().optional(),
      similarArtist: z.array(artistSchema).default([]),
    })
    .default({ similarArtist: [] }),
});

export class HomeApi {
  constructor(private readonly client: SubsonicClient) {}

  async getAlbumList(
    type: AlbumListType,
    options: AlbumListOptions = {},
    signal?: AbortSignal,
  ): Promise<Result<Page<Album>, AppError>> {
    const size = options.size ?? DEFAULT_SIZE;
    const offset = options.offset ?? 0;
    if (!Number.isInteger(size) || size < 1 || size > MAX_SIZE)
      return err({ kind: 'invalid_input', field: 'size' });
    if (!Number.isInteger(offset) || offset < 0)
      return err({ kind: 'invalid_input', field: 'offset' });
    if (type === 'byGenre' && (options.genre === undefined || options.genre === '')) {
      return err({ kind: 'invalid_input', field: 'genre' });
    }
    if (type === 'byYear' && (options.fromYear === undefined || options.toYear === undefined)) {
      return err({ kind: 'invalid_input', field: 'year' });
    }
    const res = await this.client.call(
      'getAlbumList2',
      [
        ['type', type],
        ['size', size],
        ['offset', offset],
        ['genre', type === 'byGenre' ? options.genre : undefined],
        ['fromYear', type === 'byYear' ? options.fromYear : undefined],
        ['toYear', type === 'byYear' ? options.toYear : undefined],
      ],
      signalOptions(signal),
    );
    if (!res.ok) return res;
    const parsed = parseChild(albumListSchema, res.value);
    if (!parsed.ok) return parsed;
    const items = parsed.value.albumList2.album.map(albumToAlbum);
    return ok({ items, nextOffset: items.length >= size ? offset + items.length : null });
  }

  /** Home sections load independently so one failure never blanks the screen. */
  async loadHome(signal?: AbortSignal): Promise<HomeSections> {
    const load = async (type: AlbumListType): Promise<Section> => {
      const res = await this.getAlbumList(type, { size: HOME_SECTION_SIZE }, signal);
      return res.ok ? ok(res.value.items) : res;
    };
    const [recent, frequent, newest, starred] = await Promise.all([
      load('recent'),
      load('frequent'),
      load('newest'),
      load('starred'),
    ]);
    const noHistory =
      recent.ok && recent.value.length === 0 && frequent.ok && frequent.value.length === 0;
    const discover: Section = noHistory ? await load('random') : ok([]);
    return { recent, frequent, newest, starred, discover };
  }

  /** Servers without recommendation agents answer 404/501 or error 70: that is "no suggestions". */
  async getSimilarSongs(
    id: string,
    count = DEFAULT_SIZE,
    signal?: AbortSignal,
  ): Promise<Result<readonly Track[], AppError>> {
    const res = await this.client.call(
      'getSimilarSongs2',
      [
        ['id', id],
        ['count', count],
      ],
      signalOptions(signal),
    );
    if (!res.ok) return isMissingFeature(res.error) ? ok([]) : res;
    const parsed = parseChild(songListSchema('similarSongs2'), res.value);
    return parsed.ok ? ok(songsOf(parsed.value, 'similarSongs2')) : parsed;
  }

  async getRandomSongs(
    options: {
      readonly size?: number;
      readonly genre?: string;
      readonly fromYear?: number;
      readonly toYear?: number;
    } = {},
    signal?: AbortSignal,
  ): Promise<Result<readonly Track[], AppError>> {
    const res = await this.client.call(
      'getRandomSongs',
      [
        ['size', options.size ?? DEFAULT_SIZE],
        ['genre', options.genre],
        ['fromYear', options.fromYear],
        ['toYear', options.toYear],
      ],
      signalOptions(signal),
    );
    if (!res.ok) return res;
    const parsed = parseChild(songListSchema('randomSongs'), res.value);
    return parsed.ok ? ok(songsOf(parsed.value, 'randomSongs')) : parsed;
  }

  async getTopSongs(
    artistName: string,
    count = DEFAULT_SIZE,
    signal?: AbortSignal,
  ): Promise<Result<readonly Track[], AppError>> {
    const res = await this.client.call(
      'getTopSongs',
      [
        ['artist', artistName],
        ['count', count],
      ],
      signalOptions(signal),
    );
    if (!res.ok) return isMissingFeature(res.error) ? ok([]) : res;
    const parsed = parseChild(songListSchema('topSongs'), res.value);
    return parsed.ok ? ok(songsOf(parsed.value, 'topSongs')) : parsed;
  }

  async getArtistInfo(id: string, signal?: AbortSignal): Promise<Result<ArtistInfo, AppError>> {
    const res = await this.client.call(
      'getArtistInfo2',
      [
        ['id', id],
        ['includeNotPresent', false],
      ],
      signalOptions(signal),
    );
    if (!res.ok)
      return isMissingFeature(res.error) ? ok({ biography: '', similarArtists: [] }) : res;
    const parsed = parseChild(artistInfoSchema, res.value);
    if (!parsed.ok) return parsed;
    const info = parsed.value.artistInfo2;
    return ok({
      biography: stripHtml(info.biography ?? ''),
      similarArtists: info.similarArtist.map(artistToArtist),
    });
  }
}

function isMissingFeature(error: AppError): boolean {
  return error.kind === 'unsupported' || error.kind === 'not_found';
}

function songsOf(
  value: Record<string, { song: z.infer<typeof songSchema>[] }>,
  key: string,
): Track[] {
  return (value[key]?.song ?? []).map(songToTrack);
}

const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&nbsp;': ' ',
};

/** Turns server supplied HTML (biographies) into plain text. The result is never rendered as HTML. */
export function stripHtml(input: string): string {
  return input
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot|nbsp|#39|#x27);/g, (entity) => ENTITIES[entity] ?? entity)
    .trim();
}
