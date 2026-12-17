/**
 * Synthetic OpenSubsonic server for E2E runs. It is not Navidrome: it serves the fixtures in
 * `tests/fixtures` with just enough behavior (stars, playlists, shares) to drive the UI.
 * Loopback only, invented data, no credentials are checked.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { coverPng } from '../fixtures/cover';
import { silentMp3 } from '../fixtures/audio';
import { catalog, okEnvelope } from '../fixtures/subsonic';

export const MOCK_PORT = 4533;

interface PlaylistRecord {
  id: string;
  name: string;
  owner: string;
  songIds: string[];
}

const initialPlaylists = (): PlaylistRecord[] => [
  { id: 'pl-1', name: 'Favoritas do teste', owner: 'ana', songIds: ['song-1'] },
];

const state = {
  starredSongs: new Set<string>(),
  playlists: initialPlaylists(),
  nextPlaylist: 2,
  permissions: { download: true, share: true },
};

const songById = new Map<string, (typeof catalog.songs)[number]>(
  catalog.songs.map((s) => [s.id, s]),
);
const songsOf = (ids: readonly string[]) =>
  ids.flatMap((id) => {
    const song = songById.get(id);
    return song === undefined ? [] : [song];
  });

const playlistDto = (p: PlaylistRecord) => ({
  id: p.id,
  name: p.name,
  owner: p.owner,
  public: false,
  songCount: p.songIds.length,
  changed: new Date(0).toISOString(),
});

function handle(endpoint: string, q: URLSearchParams): object | null {
  switch (endpoint) {
    case 'ping':
      return okEnvelope({});
    case 'getOpenSubsonicExtensions':
      return okEnvelope({ openSubsonicExtensions: [{ name: 'songLyrics', versions: [1] }] });
    case 'getUser':
      return okEnvelope({
        user: {
          username: 'ana',
          streamRole: true,
          downloadRole: state.permissions.download,
          shareRole: state.permissions.share,
        },
      });
    case 'getAlbumList2':
      return okEnvelope({ albumList2: { album: catalog.albums } });
    case 'getStarred2':
      return okEnvelope({
        starred2: { song: songsOf([...state.starredSongs]), album: [], artist: [] },
      });
    case 'getGenres':
      return okEnvelope({ genres: { genre: [{ value: 'Samba', songCount: 2, albumCount: 1 }] } });
    case 'getSongsByGenre':
      return okEnvelope({ songsByGenre: { song: catalog.songs.slice(0, 2) } });
    case 'search3': {
      const query = (q.get('query') ?? '').toLowerCase();
      const hit = (text: string) => text.toLowerCase().includes(query);
      return okEnvelope({
        searchResult3: {
          artist: catalog.artists.filter((a) => hit(a.name)),
          album: catalog.albums.filter((a) => hit(a.name)),
          song: catalog.songs.filter((s) => hit(s.title)),
        },
      });
    }
    case 'getAlbum': {
      const album = catalog.albums.find((a) => a.id === q.get('id'));
      if (album === undefined) return okEnvelope({}, {});
      return okEnvelope({
        album: { ...album, song: catalog.songs.filter((s) => s.albumId === album.id) },
      });
    }
    case 'getArtist': {
      const artist = catalog.artists.find((a) => a.id === q.get('id'));
      if (artist === undefined) return null;
      return okEnvelope({
        artist: { ...artist, album: catalog.albums.filter((a) => a.artistId === artist.id) },
      });
    }
    case 'getArtistInfo2':
      return okEnvelope({ artistInfo2: { biography: 'Biografia sintética.', similarArtist: [] } });
    case 'getTopSongs':
    case 'getSimilarSongs2':
      return okEnvelope({
        [endpoint === 'getTopSongs' ? 'topSongs' : 'similarSongs2']: {
          song: catalog.songs.slice(0, 2),
        },
      });
    case 'getLyricsBySongId':
      return okEnvelope({
        lyricsList: {
          structuredLyrics: [
            {
              lang: 'por',
              synced: true,
              line: [
                { start: 0, value: 'Primeira linha' },
                { start: 4000, value: 'Segunda linha' },
              ],
            },
          ],
        },
      });
    case 'star':
    case 'unstar': {
      for (const id of q.getAll('id')) {
        if (endpoint === 'star') state.starredSongs.add(id);
        else state.starredSongs.delete(id);
      }
      return okEnvelope({});
    }
    case 'getPlaylists':
      return okEnvelope({ playlists: { playlist: state.playlists.map(playlistDto) } });
    case 'getPlaylist': {
      const p = state.playlists.find((x) => x.id === q.get('id'));
      if (p === undefined) return null;
      return okEnvelope({ playlist: { ...playlistDto(p), entry: songsOf(p.songIds) } });
    }
    case 'createPlaylist': {
      const record: PlaylistRecord = {
        id: `pl-${String(state.nextPlaylist)}`,
        name: q.get('name') ?? 'Sem nome',
        owner: 'ana',
        songIds: q.getAll('songId'),
      };
      state.nextPlaylist += 1;
      state.playlists.push(record);
      return okEnvelope({ playlist: { ...playlistDto(record), entry: songsOf(record.songIds) } });
    }
    case 'updatePlaylist': {
      const p = state.playlists.find((x) => x.id === q.get('playlistId'));
      if (p === undefined) return null;
      const name = q.get('name');
      if (name !== null) p.name = name;
      const remove = new Set(q.getAll('songIndexToRemove').map(Number));
      p.songIds = p.songIds
        .filter((_, index) => !remove.has(index))
        .concat(q.getAll('songIdToAdd'));
      return okEnvelope({});
    }
    case 'deletePlaylist':
      state.playlists = state.playlists.filter((x) => x.id !== q.get('id'));
      return okEnvelope({});
    case 'createShare':
      return okEnvelope({
        shares: {
          share: [
            {
              id: 'sh-1',
              url: `http://127.0.0.1:${String(MOCK_PORT)}/share/e2e`,
              description: q.get('description') ?? '',
            },
          ],
        },
      });
    case 'scrobble':
      return okEnvelope({});
    default:
      return null;
  }
}

function send(res: ServerResponse, status: number, body: string | Uint8Array, type: string): void {
  res.writeHead(status, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
  });
  res.end(body);
}

const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${String(MOCK_PORT)}`);
  if (req.method === 'OPTIONS') {
    send(res, 204, '', 'text/plain');
    return;
  }
  if (url.pathname === '/__state' && req.method === 'POST') {
    state.permissions = {
      download: url.searchParams.get('download') !== '0',
      share: url.searchParams.get('share') !== '0',
    };
    state.starredSongs.clear();
    state.playlists = initialPlaylists();
    state.nextPlaylist = 2;
    send(res, 200, '{}', 'application/json');
    return;
  }
  const match = /\/rest\/([A-Za-z0-9]+)(?:\.view)?$/.exec(url.pathname);
  const endpoint = match?.[1];
  if (endpoint === undefined) {
    send(res, 404, 'not found', 'text/plain');
    return;
  }
  const consume = (q: URLSearchParams): void => {
    if (endpoint === 'getCoverArt') {
      send(res, 200, coverPng(), 'image/png');
      return;
    }
    if (endpoint === 'download' || endpoint === 'stream') {
      send(res, 200, silentMp3({ bitrateKbps: 128, durationMs: 1000 }), 'audio/mpeg');
      return;
    }
    const body = handle(endpoint, q);
    if (body === null) {
      send(
        res,
        200,
        JSON.stringify({
          'subsonic-response': {
            status: 'failed',
            version: '1.16.1',
            error: { code: 70, message: 'not found' },
          },
        }),
        'application/json',
      );
      return;
    }
    send(res, 200, JSON.stringify(body), 'application/json');
  };
  if (req.method === 'POST') {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk.toString('utf8');
    });
    req.on('end', () => {
      consume(new URLSearchParams(data));
    });
  } else {
    consume(url.searchParams);
  }
});

server.listen(MOCK_PORT, '127.0.0.1');
