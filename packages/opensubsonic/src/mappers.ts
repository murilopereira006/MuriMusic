import type { Album, Artist, Playlist, Track } from '@murimusic/core';
import { secondsToMs } from '@murimusic/core';
import type { AlbumDto, ArtistDto, PlaylistDto, SongDto } from './dto';

/** Drops keys whose value is undefined (required by exactOptionalPropertyTypes). */
export function compact<T extends Record<string, unknown>>(
  value: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

function nonBlank(value: string | undefined): string | undefined {
  return value !== undefined && value.trim() !== '' ? value : undefined;
}

export function songToTrack(song: SongDto): Track {
  return {
    id: song.id,
    title: song.title,
    // Missing artists stay empty: the UI shows a translated placeholder.
    artist: nonBlank(song.displayArtist) ?? nonBlank(song.artist) ?? '',
    ...compact({
      album: song.album,
      albumId: song.albumId,
      artistId: song.artistId,
      coverArt: song.coverArt,
      durationMs: song.duration === undefined ? undefined : secondsToMs(song.duration),
      bitrateKbps: song.bitRate,
      contentType: song.contentType,
      trackNumber: song.track,
      discNumber: song.discNumber,
      genre: song.genre,
    }),
  };
}

export function albumToAlbum(album: AlbumDto): Album {
  return {
    id: album.id,
    name: nonBlank(album.name) ?? nonBlank(album.title) ?? '',
    artist: nonBlank(album.displayArtist) ?? nonBlank(album.artist) ?? '',
    ...compact({
      artistId: album.artistId,
      year: album.year,
      coverArt: album.coverArt,
      songCount: album.songCount,
      durationMs: album.duration === undefined ? undefined : secondsToMs(album.duration),
      genre: album.genre,
    }),
  };
}

export function artistToArtist(artist: ArtistDto): Artist {
  return {
    id: artist.id,
    name: artist.name,
    ...compact({ coverArt: artist.coverArt, albumCount: artist.albumCount }),
  };
}

export function playlistToPlaylist(playlist: PlaylistDto): Playlist {
  return {
    id: playlist.id,
    name: playlist.name,
    ...compact({
      owner: playlist.owner,
      public: playlist.public,
      readonly: playlist.readonly,
      songCount: playlist.songCount,
      changed: playlist.changed,
      coverArt: playlist.coverArt,
    }),
  };
}
