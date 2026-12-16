/** Synthetic OpenSubsonic fixtures. Names and ids are invented; no real catalog data. */

export interface Envelope<T extends object = object> {
  'subsonic-response': {
    status: 'ok' | 'failed';
    version: string;
    type?: string;
    serverVersion?: string;
    openSubsonic?: boolean;
    error?: { code: number; message?: string };
  } & T;
}

export const PROTOCOL_VERSION = '1.16.1';

export function okEnvelope<T extends object>(
  body: T,
  extra: { openSubsonic?: boolean } = {},
): Envelope<T> {
  return {
    'subsonic-response': {
      status: 'ok',
      version: PROTOCOL_VERSION,
      type: 'navidrome',
      serverVersion: '0.0.0-fixture',
      openSubsonic: extra.openSubsonic ?? true,
      ...body,
    },
  };
}

export function failedEnvelope(code: number, message?: string): Envelope {
  return {
    'subsonic-response': {
      status: 'failed',
      version: PROTOCOL_VERSION,
      error: message === undefined ? { code } : { code, message },
    },
  };
}

export const catalog = {
  artists: [
    { id: 'artist-α', name: 'Aurora Ensemble', albumCount: 1, coverArt: 'cover:artist-α' },
    { id: 'artist-b', name: 'Banda Fictícia & Cia', albumCount: 1, coverArt: 'cover:artist-b' },
  ],
  albums: [
    {
      id: 'album-X',
      name: 'Álbum de Teste',
      artist: 'Aurora Ensemble',
      artistId: 'artist-α',
      year: 2024,
      coverArt: 'cover:album-X',
      songCount: 3,
      duration: 480,
    },
    {
      id: 'album-Y',
      name: 'Disc Two Sampler',
      artist: 'Banda Fictícia & Cia',
      artistId: 'artist-b',
      coverArt: 'cover:album-Y',
      songCount: 2,
      duration: 300,
    },
  ],
  songs: [
    {
      id: 'song-1',
      title: 'Primeira Faixa',
      artist: 'Aurora Ensemble',
      artistId: 'artist-α',
      album: 'Álbum de Teste',
      albumId: 'album-X',
      duration: 180,
      track: 1,
      discNumber: 1,
      bitRate: 320,
      contentType: 'audio/flac',
      coverArt: 'cover:album-X',
    },
    {
      id: 'song-2',
      title: 'Segunda Faixa',
      artist: 'Aurora Ensemble',
      artistId: 'artist-α',
      album: 'Álbum de Teste',
      albumId: 'album-X',
      duration: 150,
      track: 2,
      discNumber: 1,
      bitRate: 256,
      contentType: 'audio/mpeg',
      coverArt: 'cover:album-X',
    },
    {
      id: 'song-3',
      title: 'Faixa do Disco 2',
      artist: 'Aurora Ensemble',
      artistId: 'artist-α',
      album: 'Álbum de Teste',
      albumId: 'album-X',
      duration: 150,
      track: 1,
      discNumber: 2,
      contentType: 'audio/mpeg',
      coverArt: 'cover:album-X',
    },
    {
      id: 'song-4',
      title: 'Track 100% / Café?',
      artist: 'Banda Fictícia & Cia',
      artistId: 'artist-b',
      album: 'Disc Two Sampler',
      albumId: 'album-Y',
      duration: 160,
      track: 1,
      discNumber: 1,
      bitRate: 128,
      contentType: 'audio/mpeg',
    },
    {
      id: 'song-5',
      title: 'Sem Metadados Extras',
      artist: 'Banda Fictícia & Cia',
      album: 'Disc Two Sampler',
      albumId: 'album-Y',
      duration: 140,
      track: 2,
    },
  ],
} as const;
