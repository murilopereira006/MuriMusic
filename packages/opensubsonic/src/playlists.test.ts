import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { canEditPlaylist, err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { catalog, failedEnvelope, okEnvelope } from '../../../tests/fixtures/subsonic';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { PlaylistApi } from './playlists';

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

function makeApi(formPost = true) {
  return new PlaylistApi(
    new SubsonicClient({
      baseUrl: SERVER_BASE_URL,
      auth: { kind: 'apiKey', apiKey: 'k' },
      transport: new FetchTransport(),
      sleep: () => Promise.resolve(),
      formPost,
    }),
    'ana',
  );
}

const wirePlaylist = (over: object = {}) => ({
  id: 'pl-1',
  name: 'Favoritas ☀',
  owner: 'ana',
  public: false,
  songCount: 2,
  changed: '2026-12-15T10:00:00Z',
  ...over,
});

describe('playlist reads', () => {
  it('lists playlists with ownership and visibility', async () => {
    server.use(
      http.get(restUrl('getPlaylists'), () =>
        HttpResponse.json(
          okEnvelope({
            playlists: {
              playlist: [
                wirePlaylist(),
                wirePlaylist({ id: 'pl-2', owner: 'bob', readonly: true, public: true }),
              ],
            },
          }),
        ),
      ),
    );
    const res = await makeApi().getPlaylists();
    expect(res.ok && res.value.map((p) => [p.id, p.owner, p.public, p.readonly])).toEqual([
      ['pl-1', 'ana', false, undefined],
      ['pl-2', 'bob', true, true],
    ]);
  });

  it('returns an empty list without playlists', async () => {
    server.use(
      http.get(restUrl('getPlaylists'), () => HttpResponse.json(okEnvelope({ playlists: {} }))),
    );
    expect(await makeApi().getPlaylists()).toEqual({ ok: true, value: [] });
  });

  it('keeps duplicate entries and their order', async () => {
    const s = catalog.songs;
    server.use(
      http.get(restUrl('getPlaylist'), () =>
        HttpResponse.json(
          okEnvelope({
            playlist: {
              ...wirePlaylist(),
              entry: [s[0], s[1], s[0]],
              validUntil: '2026-12-31T00:00:00Z',
            },
          }),
        ),
      ),
    );
    const res = await makeApi().getPlaylist('pl-1');
    expect(res.ok && res.value.tracks.map((t) => t.id)).toEqual(['song-1', 'song-2', 'song-1']);
    expect(res.ok && res.value.validUntil).toBe('2026-12-31T00:00:00Z');
    expect(res.ok && res.value.playlist.changed).toBe('2026-12-15T10:00:00Z');
  });

  it('defaults missing entries to an empty playlist', async () => {
    server.use(
      http.get(restUrl('getPlaylist'), () =>
        HttpResponse.json(okEnvelope({ playlist: wirePlaylist() })),
      ),
    );
    const res = await makeApi().getPlaylist('pl-1');
    expect(res.ok && res.value.tracks).toEqual([]);
  });
});

describe('canEditPlaylist', () => {
  const base = { id: '1', name: 'n' };
  it('allows only owned, writable playlists', () => {
    expect(canEditPlaylist({ ...base, owner: 'ana' }, 'ana')).toBe(true);
    expect(canEditPlaylist({ ...base, owner: 'ana', readonly: true }, 'ana')).toBe(false);
    expect(canEditPlaylist({ ...base, owner: 'bob' }, 'ana')).toBe(false);
    expect(canEditPlaylist(base, 'ana')).toBe(false);
    expect(canEditPlaylist({ id: '1', name: 'ana' }, 'ana')).toBe(false);
  });
});

describe('createPlaylist', () => {
  function setupCreate(
    options: { createResponse?: object; listings?: object[][]; createStatus?: number } = {},
  ) {
    const calls: string[] = [];
    const bodies: URLSearchParams[] = [];
    let listing = 0;
    server.use(
      http.all(restUrl('createPlaylist'), async ({ request }) => {
        calls.push('create');
        bodies.push(new URLSearchParams(await request.text()));
        if (options.createStatus !== undefined)
          return new HttpResponse(null, { status: options.createStatus });
        return HttpResponse.json(
          okEnvelope(
            options.createResponse ?? { playlist: wirePlaylist({ id: 'new-1', name: 'Nova' }) },
          ),
        );
      }),
      http.get(restUrl('getPlaylists'), () => {
        calls.push('list');
        const playlists =
          (options.listings ?? [[], []])[
            Math.min(listing, (options.listings ?? [[], []]).length - 1)
          ] ?? [];
        listing += 1;
        return HttpResponse.json(okEnvelope({ playlists: { playlist: playlists } }));
      }),
      http.all(restUrl('updatePlaylist'), async ({ request }) => {
        calls.push('update');
        bodies.push(new URLSearchParams(await request.text()));
        return HttpResponse.json(okEnvelope({}));
      }),
      http.get(restUrl('getPlaylist'), () => {
        calls.push('verify');
        return HttpResponse.json(
          okEnvelope({ playlist: wirePlaylist({ id: 'new-1', name: 'Nova', public: false }) }),
        );
      }),
    );
    return { calls, bodies };
  }

  it('creates a private playlist with the given tracks in order', async () => {
    const { calls, bodies } = setupCreate();
    const res = await makeApi().createPlaylist({ name: 'Nova ♪', songIds: ['s2', 's1', 's2'] });
    expect(res).toMatchObject({ ok: true, value: { status: 'created', privateConfirmed: true } });
    expect(bodies[0]?.get('name')).toBe('Nova ♪');
    expect(bodies[0]?.getAll('songId')).toEqual(['s2', 's1', 's2']);
    expect(calls).toEqual(['list', 'create']);
  });

  it('forces the playlist private when the server reports it public and verifies', async () => {
    const { calls, bodies } = setupCreate({
      createResponse: { playlist: wirePlaylist({ id: 'new-1', name: 'Nova', public: true }) },
    });
    const res = await makeApi().createPlaylist({ name: 'Nova' });
    expect(calls).toEqual(['list', 'create', 'update', 'verify']);
    expect(bodies[1]?.get('playlistId')).toBe('new-1');
    expect(bodies[1]?.get('public')).toBe('false');
    expect(res).toMatchObject({ ok: true, value: { status: 'created', privateConfirmed: true } });
  });

  it('reconciles through the listing when the response omits the playlist', async () => {
    setupCreate({
      createResponse: {},
      listings: [
        [wirePlaylist({ id: 'old', name: 'Velha' })],
        [
          wirePlaylist({ id: 'old', name: 'Velha' }),
          wirePlaylist({ id: 'new-1', name: 'Nova', public: false }),
        ],
      ],
    });
    const res = await makeApi().createPlaylist({ name: 'Nova' });
    expect(res).toMatchObject({
      ok: true,
      value: { status: 'created', playlist: { id: 'new-1' } },
    });
  });

  it('marks the outcome uncertain when the reply is lost and the playlist cannot be found', async () => {
    const { calls } = setupCreate({ createStatus: 503, listings: [[], []] });
    const res = await makeApi().createPlaylist({ name: 'Nova' });
    expect(res).toEqual({ ok: true, value: { status: 'uncertain' } });
    expect(calls.filter((c) => c === 'create')).toHaveLength(1);
  });

  it('adopts the playlist when a lost reply actually created it', async () => {
    setupCreate({
      createStatus: 503,
      listings: [[], [wirePlaylist({ id: 'new-1', name: 'Nova' })]],
    });
    const res = await makeApi().createPlaylist({ name: 'Nova' });
    expect(res).toMatchObject({
      ok: true,
      value: { status: 'created', playlist: { id: 'new-1' } },
    });
  });

  it('does not guess when several playlists share the name', async () => {
    setupCreate({
      createStatus: 503,
      listings: [
        [],
        [wirePlaylist({ id: 'a', name: 'Nova' }), wirePlaylist({ id: 'b', name: 'Nova' })],
      ],
    });
    expect(await makeApi().createPlaylist({ name: 'Nova' })).toEqual({
      ok: true,
      value: { status: 'uncertain' },
    });
  });

  it('rejects blank names and surfaces definite failures', async () => {
    expect(await makeApi().createPlaylist({ name: '  ' })).toEqual(
      err({ kind: 'invalid_input', field: 'name' }),
    );
    server.use(
      http.get(restUrl('getPlaylists'), () => HttpResponse.json(okEnvelope({ playlists: {} }))),
      http.all(restUrl('createPlaylist'), () => HttpResponse.json(failedEnvelope(50))),
    );
    expect(await makeApi().createPlaylist({ name: 'x' })).toEqual(
      err({ kind: 'permission', code: 50 }),
    );
  });
});
