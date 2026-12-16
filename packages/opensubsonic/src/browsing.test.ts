import fc from 'fast-check';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { catalog, failedEnvelope, okEnvelope } from '../../../tests/fixtures/subsonic';
import { BrowsingApi } from './browsing';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { songToTrack } from './mappers';

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const api = new BrowsingApi(
  new SubsonicClient({
    baseUrl: SERVER_BASE_URL,
    auth: { kind: 'apiKey', apiKey: 'k' },
    transport: new FetchTransport(),
    sleep: () => Promise.resolve(),
  }),
);

describe('song mapping', () => {
  it('converts units and keeps opaque ids untouched', () => {
    const track = songToTrack({
      id: '0012',
      title: 'T',
      artist: 'A',
      duration: 180.5,
      bitRate: 320,
      contentType: 'audio/flac',
      track: 3,
      discNumber: 2,
      coverArt: 'cover:opaque',
      albumId: 'album-X',
      artistId: 'artist-α',
    });
    expect(track).toMatchObject({
      id: '0012',
      durationMs: 180_500,
      bitrateKbps: 320,
      trackNumber: 3,
      discNumber: 2,
      coverArt: 'cover:opaque',
      albumId: 'album-X',
      artistId: 'artist-α',
    });
  });

  it('prefers displayArtist and falls back to an empty artist (translated by the UI)', () => {
    expect(
      songToTrack({ id: '1', title: 'T', artist: 'A', displayArtist: 'A feat. B' }).artist,
    ).toBe('A feat. B');
    expect(songToTrack({ id: '1', title: 'T', displayArtist: '  ' }).artist).toBe('');
  });

  it('never invents cover art from the id', () => {
    expect(songToTrack({ id: '1', title: 'T' }).coverArt).toBeUndefined();
  });

  it('preserves the id and title for arbitrary valid songs', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }),
        fc.string(),
        fc.option(fc.double({ min: 0, max: 1e5, noNaN: true })),
        (id, title, duration) => {
          const track = songToTrack({ id, title, ...(duration === null ? {} : { duration }) });
          return (
            track.id === id &&
            track.title === title &&
            (track.durationMs === undefined || Number.isInteger(track.durationMs))
          );
        },
      ),
    );
  });
});

describe('getArtists', () => {
  it('flattens index groups and maps artists', async () => {
    server.use(
      http.get(restUrl('getArtists'), () =>
        HttpResponse.json(
          okEnvelope({
            artists: {
              ignoredArticles: 'The',
              index: [
                { name: 'A', artist: [catalog.artists[0]] },
                { name: 'B', artist: [catalog.artists[1]] },
              ],
            },
          }),
        ),
      ),
    );
    const res = await api.getArtists();
    expect(res.ok && res.value.map((g) => g.name)).toEqual(['A', 'B']);
    expect(res.ok && res.value[0]?.artists[0]).toEqual({
      id: 'artist-α',
      name: 'Aurora Ensemble',
      albumCount: 1,
      coverArt: 'cover:artist-α',
    });
  });

  it('treats an absent index as an empty library', async () => {
    server.use(
      http.get(restUrl('getArtists'), () => HttpResponse.json(okEnvelope({ artists: {} }))),
    );
    expect(await api.getArtists()).toEqual({ ok: true, value: [] });
  });

  it('treats error 70 as an empty library for this listing only', async () => {
    server.use(
      http.get(restUrl('getArtists'), () => HttpResponse.json(failedEnvelope(70, 'not found'))),
    );
    expect(await api.getArtists()).toEqual({ ok: true, value: [] });
    server.use(
      http.get(restUrl('getAlbum'), () => HttpResponse.json(failedEnvelope(70, 'not found'))),
    );
    expect(await api.getAlbum('x')).toEqual(err({ kind: 'not_found', code: 70 }));
  });
});

describe('getArtist', () => {
  it('returns the artist with their albums', async () => {
    server.use(
      http.get(restUrl('getArtist'), ({ request }) => {
        expect(new URL(request.url).searchParams.get('id')).toBe('artist-α');
        return HttpResponse.json(
          okEnvelope({ artist: { ...catalog.artists[0], album: [catalog.albums[0]] } }),
        );
      }),
    );
    const res = await api.getArtist('artist-α');
    expect(res.ok && res.value.artist.name).toBe('Aurora Ensemble');
    expect(res.ok && res.value.albums[0]).toMatchObject({
      id: 'album-X',
      name: 'Álbum de Teste',
      durationMs: 480_000,
      year: 2024,
    });
  });

  it('defaults a missing album collection to an empty list', async () => {
    server.use(
      http.get(restUrl('getArtist'), () =>
        HttpResponse.json(okEnvelope({ artist: { id: 'a', name: 'N' } })),
      ),
    );
    const res = await api.getArtist('a');
    expect(res.ok && res.value.albums).toEqual([]);
  });
});

describe('getAlbum', () => {
  it('groups tracks by disc and keeps the original order within a disc', async () => {
    const songs = [catalog.songs[2], catalog.songs[0], catalog.songs[1]];
    server.use(
      http.get(restUrl('getAlbum'), () =>
        HttpResponse.json(okEnvelope({ album: { ...catalog.albums[0], song: songs } })),
      ),
    );
    const res = await api.getAlbum('album-X');
    expect(res.ok && res.value.discs.map((d) => [d.number, d.tracks.map((t) => t.id)])).toEqual([
      [1, ['song-1', 'song-2']],
      [2, ['song-3']],
    ]);
    expect(res.ok && res.value.tracks.map((t) => t.id)).toEqual(['song-3', 'song-1', 'song-2']);
  });

  it('treats songs without a disc number as disc 1', async () => {
    server.use(
      http.get(restUrl('getAlbum'), () =>
        HttpResponse.json(
          okEnvelope({ album: { id: 'a', name: 'N', song: [{ id: 's', title: 'T' }] } }),
        ),
      ),
    );
    const res = await api.getAlbum('a');
    expect(res.ok && res.value.discs).toHaveLength(1);
  });

  it('reports malformed required fields as a typed protocol error', async () => {
    server.use(
      http.get(restUrl('getAlbum'), () =>
        HttpResponse.json(
          okEnvelope({ album: { id: 'a', name: 'N', song: [{ title: 'no id' }] } }),
        ),
      ),
    );
    expect(await api.getAlbum('a')).toEqual(err({ kind: 'protocol', detail: 'invalid_response' }));
  });

  it('ignores unknown fields', async () => {
    server.use(
      http.get(restUrl('getAlbum'), () =>
        HttpResponse.json(
          okEnvelope({ album: { id: 'a', name: 'N', brandNewField: { x: 1 }, song: [] } }),
        ),
      ),
    );
    expect((await api.getAlbum('a')).ok).toBe(true);
  });
});

describe('getSong', () => {
  it('returns one track', async () => {
    server.use(
      http.get(restUrl('getSong'), () => HttpResponse.json(okEnvelope({ song: catalog.songs[3] }))),
    );
    const res = await api.getSong('song-4');
    expect(res.ok && res.value.title).toBe('Track 100% / Café?');
  });

  it('fails when the song payload is missing', async () => {
    server.use(http.get(restUrl('getSong'), () => HttpResponse.json(okEnvelope({}))));
    expect(await api.getSong('x')).toEqual(err({ kind: 'protocol', detail: 'invalid_response' }));
  });
});
