import type { Album, AppError, Page, Result } from '@murimusic/core';

export type AlbumListKind = 'recent' | 'frequent' | 'newest' | 'starred' | 'random';

type Section = Result<readonly Album[], AppError>;

/** Home sections load independently: one failure never blanks the screen. */
export interface HomeData {
  readonly recent: Section;
  readonly frequent: Section;
  readonly newest: Section;
  readonly starred: Section;
  /** Random albums, only filled when there is no listening history. */
  readonly discover: Section;
}

export interface CatalogPort {
  loadHome(signal?: AbortSignal): Promise<HomeData>;
  albumList(
    kind: AlbumListKind,
    offset: number,
    signal?: AbortSignal,
  ): Promise<Result<Page<Album>, AppError>>;
  /** Short-lived authenticated artwork URL, valid in memory only; `undefined` without artwork. */
  coverUrl(coverArt: string | undefined, size: number): string | undefined;
}

/** What is available without the server. */
export interface OfflineCatalogPort {
  downloadedAlbums(): readonly {
    readonly albumId: string;
    readonly name: string;
    readonly artist: string;
    readonly trackCount: number;
    readonly coverArt?: string;
  }[];
}
