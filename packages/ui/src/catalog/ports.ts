import type { Album, Lyrics, AppError, Artist, Genre, Page, Result, Track } from '@murimusic/core';

export interface AlbumDetailView {
  readonly album: Album;
  readonly tracks: readonly Track[];
  /** Tracks grouped by disc (ascending). */
  readonly discs: readonly { readonly number: number; readonly tracks: readonly Track[] }[];
}

export interface ArtistDetailView {
  readonly artist: Artist;
  readonly albums: readonly Album[];
}

export interface ArtistInfoView {
  readonly biography: string;
  readonly similarArtists: readonly Artist[];
}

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

export interface SearchResultsView {
  readonly artists: Page<Artist>;
  readonly albums: Page<Album>;
  readonly songs: Page<Track>;
}

export interface CatalogPort {
  loadHome(signal?: AbortSignal): Promise<HomeData>;
  albumList(
    kind: AlbumListKind,
    offset: number,
    signal?: AbortSignal,
  ): Promise<Result<Page<Album>, AppError>>;
  search(query: string, signal?: AbortSignal): Promise<Result<SearchResultsView, AppError>>;
  genres(signal?: AbortSignal): Promise<Result<readonly Genre[], AppError>>;
  songsByGenre(
    genre: string,
    offset: number,
    signal?: AbortSignal,
  ): Promise<Result<Page<Track>, AppError>>;
  album(id: string, signal?: AbortSignal): Promise<Result<AlbumDetailView, AppError>>;
  artist(id: string, signal?: AbortSignal): Promise<Result<ArtistDetailView, AppError>>;
  artistInfo(id: string, signal?: AbortSignal): Promise<Result<ArtistInfoView, AppError>>;
  /** Songs similar to `trackId` (radio). Empty when the server has no suggestions. */
  similarSongs(trackId: string, signal?: AbortSignal): Promise<Result<readonly Track[], AppError>>;
  /** `null` means the server has no lyrics for this track (not an error). */
  lyrics(track: Track, signal?: AbortSignal): Promise<Result<Lyrics | null, AppError>>;
  topSongs(artistName: string, signal?: AbortSignal): Promise<Result<readonly Track[], AppError>>;
  /** Short-lived authenticated artwork URL, valid in memory only; `undefined` without artwork. */
  coverUrl(coverArt: string | undefined, size: number): string | undefined;
}

/** What is available without the server. */
export interface OfflineCatalogPort {
  /** Local search over downloaded tracks (accent and case insensitive). */
  searchTracks(query: string): readonly Track[];
  downloadedAlbums(): readonly {
    readonly albumId: string;
    readonly name: string;
    readonly artist: string;
    readonly trackCount: number;
    readonly coverArt?: string;
  }[];
}
