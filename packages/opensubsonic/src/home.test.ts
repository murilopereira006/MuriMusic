import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { catalog, failedEnvelope, okEnvelope } from '../../../tests/fixtures/subsonic';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { HomeApi, stripHtml } from './home';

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

const api = new HomeApi(
  new SubsonicClient({
    baseUrl: SERVER_BASE_URL,
    auth: { kind: 'apiKey', apiKey: 'k' },
    transport: new FetchTransport(),
    sleep: () => Promise.resolve(),
  }),
);

const albumList = (albums: readonly object[]) => okEnvelope({ albumList2: { album: albums } });

function onAlbumList(handler: (type: string, q: URLSearchParams) => object) {
  const seen: URLSearchParams[] = [];
  server.use(
    http.get(restUrl('getAlbumList2'), ({ request }) => {
      const q = new URL(request.url).searchParams;
      seen.push(q);
      return HttpResponse.json(handler(q.get('type') ?? '', q));
    }),
  );
  return seen;
}

describe('getAlbumList', () => {
  it('requests the type with default paging', async () => {
    const seen = onAlbumList(() => albumList(catalog.albums));
    const res = await api.getAlbumList('newest');
    expect([seen[0]?.get('type'), seen[0]?.get('size'), seen[0]?.get('offset')]).toEqual([
      'newest',
      '50',
      '0',
    ]);
    expect(res.ok && res.value.items).toHaveLength(2);
    expect(res.ok && res.value.nextOffset).toBeNull();
  });

  it('pages with size and offset', async () => {
    const seen = onAlbumList(() => albumList(catalog.albums));
    const res = await api.getAlbumList('frequent', { size: 2, offset: 4 });
    expect([seen[0]?.get('size'), seen[0]?.get('offset')]).toEqual(['2', '4']);
    expect(res.ok && res.value.nextOffset).toBe(6);
  });

  it('sends genre and year filters only for their types', async () => {
    const seen = onAlbumList(() => albumList([]));
    await api.getAlbumList('byGenre', { genre: 'Música Brasileira' });
    await api.getAlbumList('byYear', { fromYear: 1990, toYear: 1999 });
    await api.getAlbumList('random');
    expect(seen[0]?.get('genre')).toBe('Música Brasileira');
    expect([seen[1]?.get('fromYear'), seen[1]?.get('toYear')]).toEqual(['1990', '1999']);
    expect(seen[2]?.has('genre')).toBe(false);
    expect(seen[2]?.has('fromYear')).toBe(false);
  });

  it('validates required filters and the server size limit before calling', async () => {
    expect(await api.getAlbumList('byGenre')).toEqual(
      err({ kind: 'invalid_input', field: 'genre' }),
    );
    expect(await api.getAlbumList('byYear', { fromYear: 1990 })).toEqual(
      err({ kind: 'invalid_input', field: 'year' }),
    );
    expect(await api.getAlbumList('newest', { size: 501 })).toEqual(
      err({ kind: 'invalid_input', field: 'size' }),
    );
    expect(await api.getAlbumList('newest', { offset: -1 })).toEqual(
      err({ kind: 'invalid_input', field: 'offset' }),
    );
  });

  it('treats a missing list as empty', async () => {
    onAlbumList(() => okEnvelope({ albumList2: {} }));
    expect(await api.getAlbumList('recent')).toEqual({
      ok: true,
      value: { items: [], nextOffset: null },
    });
  });
});

describe('loadHome', () => {
  it('loads independent sections and keeps partial failures', async () => {
    onAlbumList((type) => {
      if (type === 'recent') return failedEnvelope(0, 'boom');
      return albumList(type === 'frequent' ? [] : catalog.albums.slice(0, 1));
    });
    const home = await api.loadHome();
    expect(home.recent.ok).toBe(false);
    expect(home.newest).toEqual({ ok: true, value: [expect.objectContaining({ id: 'album-X' })] });
    expect(home.starred.ok && home.starred.value).toHaveLength(1);
  });

  it('falls back to random albums when listening history is empty', async () => {
    const seen = onAlbumList((type) => albumList(type === 'random' ? catalog.albums : []));
    const home = await api.loadHome();
    expect(seen.map((q) => q.get('type'))).toContain('random');
    expect(home.discover.ok && home.discover.value).toHaveLength(2);
  });

  it('skips the fallback when there is listening history', async () => {
    const seen = onAlbumList((type) => albumList(type === 'random' ? [] : catalog.albums));
    const home = await api.loadHome();
    expect(seen.map((q) => q.get('type'))).not.toContain('random');
    expect(home.discover).toEqual({ ok: true, value: [] });
  });
});

describe('similar and recommendation lists', () => {
  it('maps similar songs with count', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('getSimilarSongs2'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(
          okEnvelope({ similarSongs2: { song: catalog.songs.slice(0, 2) } }),
        );
      }),
    );
    const res = await api.getSimilarSongs('song-1', 30);
    expect([seen[0]?.get('id'), seen[0]?.get('count')]).toEqual(['song-1', '30']);
    expect(res.ok && res.value).toHaveLength(2);
  });

  it.each([404, 501])(
    'degrades to an empty list when the server lacks recommendations (HTTP %i)',
    async (status) => {
      server.use(http.get(restUrl('getSimilarSongs2'), () => new HttpResponse(null, { status })));
      expect(await api.getSimilarSongs('x')).toEqual({ ok: true, value: [] });
    },
  );

  it('degrades to an empty list on api error 70', async () => {
    server.use(http.get(restUrl('getSimilarSongs2'), () => HttpResponse.json(failedEnvelope(70))));
    expect(await api.getSimilarSongs('x')).toEqual({ ok: true, value: [] });
  });

  it('still reports auth failures', async () => {
    server.use(http.get(restUrl('getSimilarSongs2'), () => HttpResponse.json(failedEnvelope(40))));
    expect(await api.getSimilarSongs('x')).toEqual(err({ kind: 'auth', code: 40 }));
  });

  it('loads random songs with filters', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('getRandomSongs'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(okEnvelope({ randomSongs: { song: catalog.songs } }));
      }),
    );
    const res = await api.getRandomSongs({ size: 10, genre: 'Jazz' });
    expect([seen[0]?.get('size'), seen[0]?.get('genre')]).toEqual(['10', 'Jazz']);
    expect(res.ok && res.value).toHaveLength(catalog.songs.length);
  });

  it('loads top songs by artist name', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('getTopSongs'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(okEnvelope({ topSongs: { song: [] } }));
      }),
    );
    await api.getTopSongs('Banda Fictícia & Cia');
    expect([seen[0]?.get('artist'), seen[0]?.get('count')]).toEqual(['Banda Fictícia & Cia', '50']);
  });

  it('returns artist info with a sanitized biography', async () => {
    server.use(
      http.get(restUrl('getArtistInfo2'), ({ request }) => {
        expect(new URL(request.url).searchParams.get('includeNotPresent')).toBe('false');
        return HttpResponse.json(
          okEnvelope({
            artistInfo2: {
              biography:
                'Born &amp; raised.<br/>Read more: <a href="javascript:alert(1)">Last.fm</a><script>x()</script>',
              similarArtist: [catalog.artists[1]],
            },
          }),
        );
      }),
    );
    const res = await api.getArtistInfo('artist-α');
    expect(res.ok && res.value.biography).toBe('Born & raised.\nRead more: Last.fm');
    expect(res.ok && res.value.similarArtists[0]?.name).toBe('Banda Fictícia & Cia');
  });
});

describe('stripHtml', () => {
  it('removes tags, scripts and decodes common entities', () => {
    expect(stripHtml('<p>a &lt;b&gt; &quot;c&quot; &#39;d&#39;</p><style>x{}</style>')).toBe(
      'a <b> "c" \'d\'',
    );
  });

  it('is safe on plain and empty input', () => {
    expect(stripHtml('')).toBe('');
    expect(stripHtml('plain text')).toBe('plain text');
  });
});
