import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { catalog, okEnvelope } from '../../../tests/fixtures/subsonic';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { PlayQueueApi } from './play-queue';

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

function makeApi(indexBased: boolean) {
  return new PlayQueueApi(
    new SubsonicClient({
      baseUrl: SERVER_BASE_URL,
      auth: { kind: 'apiKey', apiKey: 'k' },
      transport: new FetchTransport(),
      sleep: () => Promise.resolve(),
      formPost: true,
    }),
    { indexBasedQueue: indexBased },
  );
}

function capture(endpoint: string) {
  const seen: URLSearchParams[] = [];
  server.use(
    http.all(restUrl(endpoint), async ({ request }) => {
      const merged = new URLSearchParams(new URL(request.url).search);
      for (const [k, v] of new URLSearchParams(await request.text())) merged.append(k, v);
      seen.push(merged);
      return HttpResponse.json(okEnvelope({}));
    }),
  );
  return seen;
}

describe('saving the queue', () => {
  it('uses the classic endpoint with current id and millisecond position', async () => {
    const seen = capture('savePlayQueue');
    await makeApi(false).save({ trackIds: ['a', 'b', 'a'], currentIndex: 1, positionMs: 12_345 });
    expect(seen[0]?.getAll('id')).toEqual(['a', 'b', 'a']);
    expect(seen[0]?.get('current')).toBe('b');
    expect(seen[0]?.get('position')).toBe('12345');
  });

  it('uses the index based endpoint when announced, keeping repeated ids distinguishable', async () => {
    const seen = capture('savePlayQueueByIndex');
    await makeApi(true).save({ trackIds: ['a', 'b', 'a'], currentIndex: 2, positionMs: 0 });
    expect(seen[0]?.getAll('id')).toEqual(['a', 'b', 'a']);
    expect(seen[0]?.get('currentIndex')).toBe('2');
    expect(seen[0]?.has('current')).toBe(false);
  });

  it('clears the queue by sending no ids', async () => {
    const seen = capture('savePlayQueue');
    await makeApi(false).save({ trackIds: [], positionMs: 0 });
    expect(seen[0]?.has('id')).toBe(false);
    expect(seen[0]?.has('current')).toBe(false);
  });

  it('validates the current index and position', async () => {
    expect(await makeApi(false).save({ trackIds: ['a'], currentIndex: 3, positionMs: 0 })).toEqual(
      err({ kind: 'invalid_input', field: 'currentIndex' }),
    );
    expect(await makeApi(false).save({ trackIds: ['a'], currentIndex: 0, positionMs: -1 })).toEqual(
      err({ kind: 'invalid_input', field: 'positionMs' }),
    );
  });
});

describe('restoring the queue', () => {
  it('maps the classic queue and flags ambiguous current ids', async () => {
    server.use(
      http.get(restUrl('getPlayQueue'), () =>
        HttpResponse.json(
          okEnvelope({
            playQueue: {
              current: 'song-1',
              position: 5000,
              changed: '2026-12-15T10:00:00Z',
              changedBy: 'MuriMusic',
              entry: [catalog.songs[0], catalog.songs[1], catalog.songs[0]],
            },
          }),
        ),
      ),
    );
    const res = await makeApi(false).get();
    expect(res.ok && res.value?.tracks.map((t) => t.id)).toEqual(['song-1', 'song-2', 'song-1']);
    expect(res.ok && res.value?.currentIndex).toBe(0);
    expect(res.ok && res.value?.currentIsAmbiguous).toBe(true);
    expect(res.ok && res.value?.positionMs).toBe(5000);
    expect(res.ok && res.value?.changedBy).toBe('MuriMusic');
  });

  it('uses the exact index from the index based endpoint', async () => {
    server.use(
      http.get(restUrl('getPlayQueueByIndex'), () =>
        HttpResponse.json(
          okEnvelope({
            playQueueByIndex: {
              currentIndex: 2,
              position: 100,
              entry: [catalog.songs[0], catalog.songs[1], catalog.songs[0]],
            },
          }),
        ),
      ),
    );
    const res = await makeApi(true).get();
    expect(res.ok && res.value?.currentIndex).toBe(2);
    expect(res.ok && res.value?.currentIsAmbiguous).toBe(false);
  });

  it('treats an empty or absent queue as no queue, not an error', async () => {
    server.use(
      http.get(restUrl('getPlayQueue'), () =>
        HttpResponse.json(okEnvelope({ playQueue: { changed: '0001-01-01T00:00:00Z' } })),
      ),
    );
    expect(await makeApi(false).get()).toEqual({ ok: true, value: null });
    server.use(http.get(restUrl('getPlayQueue'), () => HttpResponse.json(okEnvelope({}))));
    expect(await makeApi(false).get()).toEqual({ ok: true, value: null });
  });

  it('clamps the position to the current track duration and never goes negative', async () => {
    server.use(
      http.get(restUrl('getPlayQueue'), () =>
        HttpResponse.json(
          okEnvelope({
            playQueue: { current: 'song-1', position: 999_999_999, entry: [catalog.songs[0]] },
          }),
        ),
      ),
    );
    const res = await makeApi(false).get();
    expect(res.ok && res.value?.positionMs).toBe(180_000);
  });

  it('falls back to the first track when the current id is missing from the queue', async () => {
    server.use(
      http.get(restUrl('getPlayQueue'), () =>
        HttpResponse.json(
          okEnvelope({ playQueue: { current: 'gone', position: 10, entry: [catalog.songs[1]] } }),
        ),
      ),
    );
    const res = await makeApi(false).get();
    expect(res.ok && res.value?.currentIndex).toBe(0);
    expect(res.ok && res.value?.positionMs).toBe(0);
  });
});
