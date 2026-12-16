import { beforeAll, describe, expect, it } from 'vitest';
import { negotiateCapabilities } from '../../packages/opensubsonic/src/index';
import { SEED_TRACKS } from '../../docker/scripts/seed-music';
import { apis, BASE, clientFor, prepareServer } from './support';

const client = clientFor();
const api = apis(client);

async function firstAlbumTracks() {
  const artists = await api.browse.getArtists();
  if (!artists.ok) throw new Error('artists');
  const aurora = artists.value.flatMap((g) => g.artists).find((a) => a.name === 'Aurora Ensemble');
  if (aurora === undefined) throw new Error('Aurora Ensemble missing');
  const detail = await api.browse.getArtist(aurora.id);
  const album = detail.ok ? detail.value.albums[0] : undefined;
  if (album === undefined) throw new Error('album missing');
  const full = await api.browse.getAlbum(album.id);
  if (!full.ok) throw new Error('album detail');
  return full.value;
}

beforeAll(async () => {
  expect(BASE).not.toBe('');
  await prepareServer(2);
});

describe('live Navidrome: authentication and capabilities', () => {
  it('negotiates capabilities with a real OpenSubsonic server', async () => {
    const result = await negotiateCapabilities(client);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.server.openSubsonic).toBe(true);
    expect(result.value.server.type).toBe('navidrome');
    expect(result.value.username).toBe('muri-test');
    expect(result.value.permissions.stream).toBe(true);
  });

  it('rejects a wrong password as an auth error', async () => {
    const result = await negotiateCapabilities(clientFor('definitely-wrong'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe('auth');
  });
});

describe('live Navidrome: browsing and search', () => {
  it('lists the seeded artists, albums and tracks with their tags', async () => {
    const album = await firstAlbumTracks();
    expect(album.album.name).toBe('Álbum de Teste');
    expect(album.tracks.map((t) => t.title)).toEqual(
      SEED_TRACKS.filter((t) => t.album === 'Álbum de Teste').map((t) => t.title),
    );
    expect(album.tracks[0]?.genre).toBe('Samba');
  });

  it('finds tracks by search, including accents', async () => {
    const result = await api.search.search({ query: 'Café' });
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.value.songs.items.map((t) => t.title)).toContain('Track 100% Café');
  });

  it('lists genres and the songs of a genre', async () => {
    const genres = await api.search.getGenres();
    expect(genres.ok && genres.value.map((g) => g.name)).toEqual(
      expect.arrayContaining(['Samba', 'Jazz']),
    );
    const songs = await api.search.getSongsByGenre('Jazz', { count: 10, offset: 0 });
    expect(songs.ok && songs.value.items).toHaveLength(2);
  });
});

describe('live Navidrome: favorites', () => {
  it('stars and unstars a track and reflects it in getStarred', async () => {
    const { tracks } = await firstAlbumTracks();
    const track = tracks[0];
    if (track === undefined) throw new Error('no track');
    expect((await api.starred.star({ trackIds: [track.id] })).ok).toBe(true);
    const starred = await api.starred.getStarred();
    expect(starred.ok && starred.value.songs.map((t) => t.id)).toContain(track.id);
    expect((await api.starred.unstar({ trackIds: [track.id] })).ok).toBe(true);
    const after = await api.starred.getStarred();
    expect(after.ok && after.value.songs.map((t) => t.id)).not.toContain(track.id);
  });
});

describe('live Navidrome: playlists', () => {
  it('creates, edits and deletes a playlist with the real conflict-aware API', async () => {
    const { tracks } = await firstAlbumTracks();
    const ids = tracks.map((t) => t.id);
    const created = await api.playlists.createPlaylist({
      name: 'Lista de integração',
      songIds: ids.slice(0, 2),
    });
    expect(created.ok && created.value.status).toBe('created');
    if (!created.ok || created.value.status !== 'created') return;
    const id = created.value.playlist.id;

    const detail = await api.playlists.getPlaylist(id);
    expect(detail.ok && detail.value.tracks.map((t) => t.id)).toEqual(ids.slice(0, 2));

    const edited = await api.playlists.editPlaylist(id, {
      removeIndices: [0],
      addSongIds: [ids[2] ?? ''],
    });
    expect(edited.ok && edited.value.status).toBe('applied');
    const after = await api.playlists.getPlaylist(id);
    expect(after.ok && after.value.tracks.map((t) => t.id)).toEqual([ids[1], ids[2]]);

    const removed = await api.playlists.deletePlaylist(id);
    expect(removed.ok).toBe(true);
    const list = await api.playlists.getPlaylists();
    expect(list.ok && list.value.map((p) => p.id)).not.toContain(id);
  });
});

describe('live Navidrome: streaming, transcoding and downloads', () => {
  async function bytesOf(url: string, headers: Record<string, string> = {}) {
    const response = await fetch(url, { headers });
    return { response, bytes: new Uint8Array(await response.arrayBuffer()) };
  }

  it('streams the original and honors HTTP range requests', async () => {
    const { tracks } = await firstAlbumTracks();
    const first = tracks[0];
    if (first === undefined) throw new Error('no track');
    const url = client.buildUrl('stream', [
      ['id', first.id],
      ['format', 'raw'],
    ]);
    const full = await bytesOf(url);
    expect(full.response.status).toBe(200);
    expect(full.response.headers.get('content-type')).toContain('audio/mpeg');
    expect(full.bytes.length).toBeGreaterThan(1000);

    const part = await bytesOf(url, { Range: 'bytes=0-99' });
    expect(part.response.status).toBe(206);
    expect(part.bytes.length).toBe(100);
  });

  it('transcodes to a lower bitrate on request', async () => {
    const { tracks } = await firstAlbumTracks();
    const first = tracks[0];
    if (first === undefined) throw new Error('no track');
    const original = await bytesOf(
      client.buildUrl('stream', [
        ['id', first.id],
        ['format', 'raw'],
      ]),
    );
    const small = await bytesOf(
      client.buildUrl('stream', [
        ['id', first.id],
        ['format', 'mp3'],
        ['maxBitRate', 64],
      ]),
    );
    expect(small.response.status).toBe(200);
    expect(small.bytes.length).toBeGreaterThan(0);
    expect(small.bytes.length).toBeLessThan(original.bytes.length);
  });

  it('downloads the original file byte for byte', async () => {
    const { tracks } = await firstAlbumTracks();
    const first = tracks[0];
    if (first === undefined) throw new Error('no track');
    const downloaded = await bytesOf(client.buildUrl('download', [['id', first.id]]));
    const streamed = await bytesOf(
      client.buildUrl('stream', [
        ['id', first.id],
        ['format', 'raw'],
      ]),
    );
    expect(downloaded.response.status).toBe(200);
    expect(Array.from(downloaded.bytes)).toEqual(Array.from(streamed.bytes));
    expect(downloaded.bytes.slice(0, 3)).toEqual(new TextEncoder().encode('ID3'));
  });
});

describe('live Navidrome: playback reporting', () => {
  it('accepts now-playing and a submission scrobble', async () => {
    const { tracks } = await firstAlbumTracks();
    const first = tracks[0];
    if (first === undefined) throw new Error('no track');
    expect((await api.scrobble.nowPlaying(first.id)).ok).toBe(true);
    expect((await api.scrobble.submit(first.id, Date.now())).ok).toBe(true);
  });
});
