import { err, type AppError, type Result } from '@murimusic/core';
import type { AlbumListKind, CatalogPort, HomeData } from '@murimusic/ui';
import type { ApiSet } from './api-provider';

export interface ApiSource {
  get(): Promise<Result<ApiSet, AppError>>;
  peek(): ApiSet | null;
  onChange(listener: () => void): () => void;
}

const COVER_CACHE_LIMIT = 500;

/** Adapts the OpenSubsonic API classes to the catalog port consumed by the UI. */
export function createCatalogPort(source: ApiSource): CatalogPort {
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
