import { err, ok, type AppError, type Lyrics, type Result } from '@murimusic/core';
import type { AlbumListKind, CatalogPort, HomeData } from '@murimusic/ui';
import type { ApiSet } from './api-provider';

export interface ApiSource {
  get(): Promise<Result<ApiSet, AppError>>;
  peek(): ApiSet | null;
  onChange(listener: () => void): () => void;
}

/** Biographies from Last.fm come with HTML links; the UI shows plain text only. */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

const COVER_CACHE_LIMIT = 500;

/** Adapts the OpenSubsonic API classes to the catalog port consumed by the UI. */
export interface CatalogOptions {
  /** Lyrics stored with downloads, used while offline. */
  readonly offlineLyrics?: (trackId: string) => Lyrics | null;
  readonly isOffline?: () => boolean;
}

export function createCatalogPort(source: ApiSource, options: CatalogOptions = {}): CatalogPort {
  // Authenticated artwork URLs carry a random salt: cache them so images are not refetched on
  // every render. Memory only, dropped on any account change.
  const covers = new Map<string, string>();
  source.onChange(() => {
    covers.clear();
  });

  return {
    async loadHome(signal) {
      const apis = await source.get();
      if (!apis.ok) {
        const failed = err(apis.error);
        return {
          recent: failed,
          frequent: failed,
          newest: failed,
          starred: failed,
          discover: failed,
        } satisfies HomeData;
      }
      return apis.value.home.loadHome(signal);
    },
    async albumList(kind: AlbumListKind, offset, signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      return apis.value.home.getAlbumList(kind, { offset, size: 40 }, signal);
    },
    async search(query, signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      return apis.value.search.search({ query }, signal);
    },
    async genres(signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      return apis.value.search.getGenres(signal);
    },
    async songsByGenre(genre, offset, signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      return apis.value.search.getSongsByGenre(genre, { count: 50, offset }, signal);
    },
    async album(id, signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      return apis.value.browse.getAlbum(id, signal);
    },
    async artist(id, signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      return apis.value.browse.getArtist(id, signal);
    },
    async artistInfo(id, signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      const info = await apis.value.home.getArtistInfo(id, signal);
      return info.ok ? ok({ ...info.value, biography: plainText(info.value.biography) }) : info;
    },
    async lyrics(track, signal) {
      const stored = options.offlineLyrics?.(track.id) ?? null;
      if (stored !== null && options.isOffline?.() === true) return ok(stored);
      if (options.isOffline?.() === true) return ok(null);
      const apis = await source.get();
      if (!apis.ok) return stored === null ? apis : ok(stored);
      const found = await apis.value.lyrics.getLyrics(
        { songId: track.id, artist: track.artist, title: track.title },
        signal,
      );
      return found.ok && found.value === null && stored !== null ? ok(stored) : found;
    },
    async similarSongs(trackId, signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      return apis.value.home.getSimilarSongs(trackId, 30, signal);
    },
    async topSongs(artistName, signal) {
      const apis = await source.get();
      if (!apis.ok) return apis;
      return apis.value.home.getTopSongs(artistName, 10, signal);
    },
    coverUrl(coverArt, size) {
      if (coverArt === undefined) return undefined;
      const client = source.peek()?.client;
      if (client === undefined) return undefined;
      const key = `${coverArt}|${String(size)}`;
      const cached = covers.get(key);
      if (cached !== undefined) return cached;
      const url = client.buildUrl('getCoverArt', [
        ['id', coverArt],
        ['size', size],
        ['square', true],
      ]);
      if (covers.size >= COVER_CACHE_LIMIT) covers.clear();
      covers.set(key, url);
      return url;
    },
  };
}
