import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { catalog, okEnvelope } from '../../../tests/fixtures/subsonic';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { SearchApi } from './search';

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

const api = new SearchApi(
  new SubsonicClient({
    baseUrl: SERVER_BASE_URL,
    auth: { kind: 'apiKey', apiKey: 'k' },
    transport: new FetchTransport(),
    sleep: () => Promise.resolve(),
  }),
);

function captureSearch(body: object = okEnvelope({ searchResult3: {} })) {
  const seen: URLSearchParams[] = [];
  server.use(
    http.get(restUrl('search3'), ({ request }) => {
      seen.push(new URL(request.url).searchParams);
      return HttpResponse.json(body);
    }),
  );
  return seen;
}

describe('search', () => {
  it('sends independent offsets and default counts', async () => {
    const seen = captureSearch();
    await api.search({
      query: 'Jazz & Blues',
      artists: { count: 5, offset: 10 },
      albums: { count: 6, offset: 20 },
      songs: { count: 7, offset: 30 },
    });
    const q = seen[0];
    expect(q?.get('query')).toBe('Jazz & Blues');
    expect([q?.get('artistCount'), q?.get('artistOffset')]).toEqual(['5', '10']);
    expect([q?.get('albumCount'), q?.get('albumOffset')]).toEqual(['6', '20']);
    expect([q?.get('songCount'), q?.get('songOffset')]).toEqual(['7', '30']);
  });

  it('uses the documented default page sizes', async () => {
    const seen = captureSearch();
    await api.search({ query: 'ab' });
    const q = seen[0];
    expect([q?.get('artistCount'), q?.get('albumCount'), q?.get('songCount')]).toEqual([
      '20',
      '20',
      '50',
    ]);
    expect([q?.get('artistOffset'), q?.get('albumOffset'), q?.get('songOffset')]).toEqual([
      '0',
      '0',
      '0',
    ]);
  });

  it('does not call the server for a single character or blank query', async () => {
    const seen = captureSearch();
    expect(await api.search({ query: 'a' })).toEqual(
      err({ kind: 'invalid_input', field: 'query.too_short' }),
    );
    expect(await api.search({ query: '   ' })).toEqual(
      err({ kind: 'invalid_input', field: 'query.too_short' }),
    );
    expect(seen).toHaveLength(0);
  });

  it('counts characters, not UTF-16 units', async () => {
    const seen = captureSearch();
    await api.search({ query: '日本' });
    expect(seen).toHaveLength(1);
  });

  it('maps categorized results and computes next offsets from page fullness', async () => {
    captureSearch(
      okEnvelope({
        searchResult3: {
          artist: [catalog.artists[0]],
          album: catalog.albums,
          song: catalog.songs.slice(0, 3),
        },
      }),
    );
    const res = await api.search({
      query: 'au',
      artists: { count: 1, offset: 0 },
      albums: { count: 5, offset: 0 },
      songs: { count: 3, offset: 0 },
    });
    expect(res.ok && res.value.artists.nextOffset).toBe(1);
    expect(res.ok && res.value.albums.nextOffset).toBeNull();
    expect(res.ok && res.value.songs.nextOffset).toBe(3);
    expect(res.ok && res.value.songs.items[0]?.title).toBe('Primeira Faixa');
  });

  it('returns empty pages when nothing matches', async () => {
    captureSearch(okEnvelope({ searchResult3: {} }));
    const res = await api.search({ query: 'zzz' });
    expect(res).toEqual({
      ok: true,
      value: {
        artists: { items: [], nextOffset: null },
        albums: { items: [], nextOffset: null },
        songs: { items: [], nextOffset: null },
      },
    });
  });

  it('can be cancelled', async () => {
    captureSearch();
    const controller = new AbortController();
    controller.abort();
    expect(await api.search({ query: 'ab' }, controller.signal)).toEqual(
      err({ kind: 'cancelled' }),
    );
  });

  it('rejects invalid slices', async () => {
    expect(await api.search({ query: 'ab', songs: { count: -1, offset: 0 } })).toEqual(
      err({ kind: 'invalid_input', field: 'songs' }),
    );
    expect(await api.search({ query: 'ab', songs: { count: 10, offset: 1.5 } })).toEqual(
      err({ kind: 'invalid_input', field: 'songs' }),
    );
  });
});

describe('catalog pagination with an empty query', () => {
  it('requests one type only and zeroes the others', async () => {
    const seen = captureSearch(okEnvelope({ searchResult3: { song: catalog.songs } }));
    const res = await api.browseCatalog('songs', { count: 5, offset: 100 });
    const q = seen[0];
    expect(q?.get('query')).toBe('');
    expect([q?.get('artistCount'), q?.get('albumCount'), q?.get('songCount')]).toEqual([
      '0',
      '0',
      '5',
    ]);
    expect(q?.get('songOffset')).toBe('100');
    expect(res.ok && res.value.nextOffset).toBe(105);
  });

  it('stops at a short page', async () => {
    captureSearch(okEnvelope({ searchResult3: { song: [catalog.songs[0]] } }));
    const res = await api.browseCatalog('songs', { count: 5, offset: 0 });
    expect(res.ok && res.value.nextOffset).toBeNull();
  });
});

describe('genres', () => {
  it('lists genres with unicode names', async () => {
    server.use(
      http.get(restUrl('getGenres'), () =>
        HttpResponse.json(
          okEnvelope({
            genres: {
              genre: [
                { value: 'Música Brasileira', songCount: 10, albumCount: 2 },
                { value: 'Jazz' },
              ],
            },
          }),
        ),
      ),
    );
    const res = await api.getGenres();
    expect(res).toEqual({
      ok: true,
      value: [{ name: 'Música Brasileira', songCount: 10, albumCount: 2 }, { name: 'Jazz' }],
    });
  });

  it('returns an empty list when the server has no genres', async () => {
    server.use(http.get(restUrl('getGenres'), () => HttpResponse.json(okEnvelope({ genres: {} }))));
    expect(await api.getGenres()).toEqual({ ok: true, value: [] });
  });

  it('pages songs by genre', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('getSongsByGenre'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(okEnvelope({ songsByGenre: { song: catalog.songs.slice(0, 2) } }));
      }),
    );
    const res = await api.getSongsByGenre('Música Brasileira', { count: 2, offset: 4 });
    expect(seen[0]?.get('genre')).toBe('Música Brasileira');
    expect([seen[0]?.get('count'), seen[0]?.get('offset')]).toEqual(['2', '4']);
    expect(res.ok && res.value.nextOffset).toBe(6);
  });
});
