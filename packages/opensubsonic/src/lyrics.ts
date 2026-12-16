import { err, ok, type AppError, type LyricLine, type Lyrics, type Result } from '@murimusic/core';
import { z } from 'zod';
import { signalOptions } from './browsing';
import type { SubsonicClient } from './client';
import { parseChild } from './parse';

const structuredLyricsSchema = z.looseObject({
  lang: z.string().default('und'),
  synced: z.boolean().default(false),
  offset: z.number().optional(),
  line: z.array(z.looseObject({ start: z.number().optional(), value: z.string() })).default([]),
});
type StructuredLyricsDto = z.infer<typeof structuredLyricsSchema>;

const lyricsBySongSchema = z.object({
  lyricsList: z
    .looseObject({ structuredLyrics: z.array(structuredLyricsSchema).default([]) })
    .default({ structuredLyrics: [] }),
});
const legacyLyricsSchema = z.object({
  lyrics: z.looseObject({ value: z.string().optional() }).default({}),
});

export interface LyricsRequest {
  readonly songId: string;
  /** Needed only for the legacy fallback. */
  readonly artist?: string;
  readonly title?: string;
  readonly preferredLang?: string;
}

export class LyricsApi {
  constructor(private readonly client: SubsonicClient) {}

  /** Lyrics come from the server only (no scraping). Missing lyrics are `null`, not an error. */
  async getLyrics(
    request: LyricsRequest,
    signal?: AbortSignal,
  ): Promise<Result<Lyrics | null, AppError>> {
    const res = await this.client.call(
      'getLyricsBySongId',
      [['id', request.songId]],
      signalOptions(signal),
    );
    if (res.ok) {
      const parsed = parseChild(lyricsBySongSchema, res.value);
      return parsed.ok
        ? ok(selectLyrics(parsed.value.lyricsList.structuredLyrics, request.preferredLang))
        : parsed;
    }
    if (res.error.kind !== 'unsupported' && res.error.kind !== 'not_found') return res;
    if (request.artist === undefined || request.title === undefined) return ok(null);
    return this.getLegacy(request.artist, request.title, signal);
  }

  private async getLegacy(
    artist: string,
    title: string,
    signal: AbortSignal | undefined,
  ): Promise<Result<Lyrics | null, AppError>> {
    const res = await this.client.call(
      'getLyrics',
      [
        ['artist', artist],
        ['title', title],
      ],
      signalOptions(signal),
    );
    if (!res.ok)
      return res.error.kind === 'unsupported' || res.error.kind === 'not_found' ? ok(null) : res;
    const parsed = parseChild(legacyLyricsSchema, res.value);
    if (!parsed.ok) return err(parsed.error);
    const text = parsed.value.lyrics.value ?? '';
    if (text.trim() === '') return ok(null);
    return ok({
      synced: false,
      lang: 'und',
      lines: text.split(/\r?\n/).map((line) => ({ text: line })),
    });
  }
}

/**
 * Picks the main lyric track (synced first, then the preferred language) and normalizes it.
 * OpenSubsonic `offset` is in ms where a positive value makes lyrics appear sooner, so the
 * displayed start is `start - offset`.
 */
export function selectLyrics(
  entries: readonly StructuredLyricsDto[],
  preferredLang?: string,
): Lyrics | null {
  const usable = entries.filter((entry) => entry.line.length > 0);
  if (usable.length === 0) return null;
  const rank = (entry: StructuredLyricsDto): number =>
    (entry.synced ? 0 : 2) + (preferredLang !== undefined && entry.lang === preferredLang ? 0 : 1);
  const [chosen] = [...usable].sort((a, b) => rank(a) - rank(b));
  if (chosen === undefined) return null;

  const timed = chosen.synced && chosen.line.every((line) => line.start !== undefined);
  if (!timed) {
    return {
      synced: false,
      lang: chosen.lang,
      lines: chosen.line.map((line) => ({ text: line.value })),
    };
  }
  const offset = chosen.offset ?? 0;
  const lines: LyricLine[] = chosen.line
    .map((line, index) => ({ line, index }))
    .sort((a, b) => (a.line.start ?? 0) - (b.line.start ?? 0) || a.index - b.index)
    .map(({ line }) => ({
      startMs: Math.max(0, Math.round((line.start ?? 0) - offset)),
      text: line.value,
    }));
  return { synced: true, lang: chosen.lang, lines };
}
