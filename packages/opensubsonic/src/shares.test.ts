import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { failedEnvelope, okEnvelope } from '../../../tests/fixtures/subsonic';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { DEFAULT_SHARE_TTL_MS, ShareApi, defaultShareExpiry } from './shares';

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

function makeApi(canShare = true) {
  return new ShareApi(
    new SubsonicClient({
      baseUrl: SERVER_BASE_URL,
      auth: { kind: 'apiKey', apiKey: 'k' },
      transport: new FetchTransport(),
      sleep: () => Promise.resolve(),
    }),
    { canShare },
  );
}

const wireShare = (over: object = {}) => ({
  id: 'sh-1',
  url: 'https://music.example.test/navidrome/share/abc123',
  description: 'minha playlist',
  expires: '2026-12-22T12:00:00Z',
  created: '2026-12-15T12:00:00Z',
  visitCount: 0,
  ...over,
});

describe('defaultShareExpiry', () => {
  it('suggests seven days from now', () => {
    expect(DEFAULT_SHARE_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(defaultShareExpiry(1_000)).toBe(1_000 + DEFAULT_SHARE_TTL_MS);
  });
});

describe('createShare', () => {
  it('sends ids, description and an epoch millisecond expiry and never makes the link downloadable', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('createShare'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(okEnvelope({ shares: { share: [wireShare()] } }));
      }),
    );
    const res = await makeApi().createShare({
      ids: ['al-1'],
      description: 'minha playlist',
      expiresAtMs: 1_800_000_000_000,
    });
    expect(seen[0]?.getAll('id')).toEqual(['al-1']);
    expect(seen[0]?.get('expires')).toBe('1800000000000');
    expect(seen[0]?.get('downloadable')).toBe('false');
    expect(res.ok && res.value).toEqual({
      id: 'sh-1',
      url: 'https://music.example.test/navidrome/share/abc123',
      description: 'minha playlist',
      expiresAtMs: Date.parse('2026-12-22T12:00:00Z'),
    });
  });

  it('refuses when the account may not share, without calling the server', async () => {
    const seen: string[] = [];
    server.use(
      http.get(restUrl('createShare'), () => {
        seen.push('x');
        return HttpResponse.json(okEnvelope({}));
      }),
    );
    expect(await makeApi(false).createShare({ ids: ['a'] })).toEqual(err({ kind: 'permission' }));
    expect(seen).toHaveLength(0);
  });

  it('requires at least one id', async () => {
    expect(await makeApi().createShare({ ids: [] })).toEqual(
      err({ kind: 'invalid_input', field: 'ids' }),
    );
  });

  it('never retries share creation automatically', async () => {
    let calls = 0;
    server.use(
      http.get(restUrl('createShare'), () => {
        calls += 1;
        return new HttpResponse(null, { status: 503 });
      }),
    );
    expect(await makeApi().createShare({ ids: ['a'] })).toEqual(
      err({ kind: 'server', status: 503 }),
    );
    expect(calls).toBe(1);
  });

  it.each([
    ['https://ana:pw@music.example.test/share/x', 'credentials'],
    ['https://music.example.test/share/x?u=ana&t=tok&s=salt', 'auth_params'],
    ['https://music.example.test/share/x?apiKey=k', 'auth_params'],
    ['javascript:alert(1)', 'scheme'],
    ['not a url', 'scheme'],
  ])('rejects a returned link that leaks credentials or is unsafe (%s)', async (url) => {
    server.use(
      http.get(restUrl('createShare'), () =>
        HttpResponse.json(okEnvelope({ shares: { share: [wireShare({ url })] } })),
      ),
    );
    expect(await makeApi().createShare({ ids: ['a'] })).toEqual(
      err({ kind: 'protocol', detail: 'unsafe_share_url' }),
    );
  });

  it('fails when the server returns no share', async () => {
    server.use(
      http.get(restUrl('createShare'), () => HttpResponse.json(okEnvelope({ shares: {} }))),
    );
    expect(await makeApi().createShare({ ids: ['a'] })).toEqual(
      err({ kind: 'protocol', detail: 'invalid_response' }),
    );
  });

  it('maps a disabled sharing feature (error 50) to permission', async () => {
    server.use(http.get(restUrl('createShare'), () => HttpResponse.json(failedEnvelope(50))));
    expect(await makeApi().createShare({ ids: ['a'] })).toEqual(
      err({ kind: 'permission', code: 50 }),
    );
  });
});

describe('listing and revoking', () => {
  it('lists the account links', async () => {
    server.use(
      http.get(restUrl('getShares'), () =>
        HttpResponse.json(
          okEnvelope({
            shares: { share: [wireShare(), wireShare({ id: 'sh-2', expires: undefined })] },
          }),
        ),
      ),
    );
    const res = await makeApi().getShares();
    expect(res.ok && res.value.map((s) => s.id)).toEqual(['sh-1', 'sh-2']);
    expect(res.ok && res.value[1]?.expiresAtMs).toBeUndefined();
  });

  it('revokes a link', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('deleteShare'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(okEnvelope({}));
      }),
    );
    expect((await makeApi().deleteShare('sh-1')).ok).toBe(true);
    expect(seen[0]?.get('id')).toBe('sh-1');
  });
});
