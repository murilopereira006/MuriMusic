import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { catalog, okEnvelope } from '../../../tests/fixtures/subsonic';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { StarredApi } from './starred';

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

function makeApi(formPost: boolean) {
  return new StarredApi(
    new SubsonicClient({
      baseUrl: SERVER_BASE_URL,
      auth: { kind: 'apiKey', apiKey: 'k' },
      transport: new FetchTransport(),
      sleep: () => Promise.resolve(),
      formPost,
    }),
  );
}

function capture(endpoint: string) {
  const seen: { method: string; query: URLSearchParams; body: URLSearchParams }[] = [];
  server.use(
    http.all(restUrl(endpoint), async ({ request }) => {
      seen.push({
        method: request.method,
        query: new URL(request.url).searchParams,
        body: new URLSearchParams(await request.text()),
      });
      return HttpResponse.json(okEnvelope({}));
    }),
  );
  return seen;
}

describe('star and unstar', () => {
  it('serializes tracks, albums and artists as repeated typed ids', async () => {
    const seen = capture('star');
    const res = await makeApi(false).star({
      trackIds: ['s1', 's2'],
      albumIds: ['al-X'],
      artistIds: ['artist-α'],
    });
    expect(res.ok).toBe(true);
    const q = seen[0]?.query;
    expect(q?.getAll('id')).toEqual(['s1', 's2']);
    expect(q?.getAll('albumId')).toEqual(['al-X']);
    expect(q?.getAll('artistId')).toEqual(['artist-α']);
  });

  it('unstars with the same wire format', async () => {
    const seen = capture('unstar');
    await makeApi(false).unstar({ trackIds: ['s1'] });
    expect(seen[0]?.query.getAll('id')).toEqual(['s1']);
  });

  it('rejects a request without ids', async () => {
    expect(await makeApi(false).star({})).toEqual(err({ kind: 'invalid_input', field: 'ids' }));
  });

  it('posts long id lists as a form when formPost is available and never truncates', async () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `song-${String(i).padStart(6, '0')}`);
    const seen = capture('star');
    await makeApi(true).star({ trackIds: ids });
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.body.getAll('id')).toEqual(ids);
    expect(seen[0]?.query.has('id')).toBe(false);
  });

  it('reports an unsupported operation instead of truncating when formPost is missing', async () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `song-${String(i).padStart(6, '0')}`);
    const seen = capture('star');
    expect(await makeApi(false).star({ trackIds: ids })).toEqual(
      err({ kind: 'unsupported', feature: 'long_request' }),
    );
    expect(seen).toHaveLength(0);
  });
});

describe('getStarred', () => {
  it('maps artists, albums and songs', async () => {
    server.use(
      http.get(restUrl('getStarred2'), () =>
        HttpResponse.json(
          okEnvelope({
            starred2: {
              artist: [catalog.artists[0]],
              album: [catalog.albums[0]],
              song: [catalog.songs[0]],
            },
          }),
        ),
      ),
    );
    const res = await makeApi(false).getStarred();
    expect(
      res.ok && [res.value.artists.length, res.value.albums.length, res.value.songs.length],
    ).toEqual([1, 1, 1]);
  });

  it('returns empty collections when nothing is starred', async () => {
    server.use(
      http.get(restUrl('getStarred2'), () => HttpResponse.json(okEnvelope({ starred2: {} }))),
    );
    expect(await makeApi(false).getStarred()).toEqual({
      ok: true,
      value: { artists: [], albums: [], songs: [] },
    });
  });
});
