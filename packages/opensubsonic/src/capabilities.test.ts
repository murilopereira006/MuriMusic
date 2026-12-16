import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { failedEnvelope, okEnvelope } from '../../../tests/fixtures/subsonic';
import { negotiateCapabilities } from './capabilities';
import { SubsonicClient, type ClientOptions } from './client';
import { FetchTransport } from './fetch-transport';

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

function client(
  auth: ClientOptions['auth'] = { kind: 'password', username: 'ana', password: 'pw' },
): SubsonicClient {
  return new SubsonicClient({
    baseUrl: SERVER_BASE_URL,
    auth,
    transport: new FetchTransport(),
    sleep: () => Promise.resolve(),
  });
}

const extensions = (names: string[]) =>
  okEnvelope({ openSubsonicExtensions: names.map((name) => ({ name, versions: [1] })) });
const user = (roles: Record<string, boolean>) =>
  okEnvelope({ user: { username: 'ana', ...roles } });

describe('negotiateCapabilities', () => {
  it('reads extensions, validates the session and loads permissions', async () => {
    const calls: string[] = [];
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), ({ request }) => {
        calls.push(`ext:${String(new URL(request.url).searchParams.has('t'))}`);
        return HttpResponse.json(
          extensions(['formPost', 'indexBasedQueue', 'transcodeOffset', 'songLyrics']),
        );
      }),
      http.get(restUrl('ping'), () => {
        calls.push('ping');
        return HttpResponse.json(okEnvelope({}));
      }),
      http.get(restUrl('getUser'), ({ request }) => {
        calls.push(`user:${new URL(request.url).searchParams.get('username') ?? ''}`);
        return HttpResponse.json(user({ streamRole: true, downloadRole: true, shareRole: false }));
      }),
    );
    const res = await negotiateCapabilities(client());
    expect(calls).toEqual(['ext:false', 'ping', 'user:ana']);
    expect(res).toEqual({
      ok: true,
      value: {
        server: { type: 'navidrome', version: '0.0.0-fixture', openSubsonic: true },
        username: 'ana',
        extensions: { formPost: [1], indexBasedQueue: [1], transcodeOffset: [1], songLyrics: [1] },
        features: {
          formPost: true,
          apiKeyAuth: false,
          indexBasedQueue: true,
          transcodeOffset: true,
          songLyrics: true,
          topSongsById: false,
        },
        permissions: { stream: true, download: true, share: false },
      },
    });
  });

  it('treats a missing extensions endpoint as an empty list', async () => {
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), () => new HttpResponse(null, { status: 404 })),
      http.get(restUrl('ping'), () => HttpResponse.json(okEnvelope({}, { openSubsonic: false }))),
      http.get(restUrl('getUser'), () =>
        HttpResponse.json(user({ streamRole: true, downloadRole: false })),
      ),
    );
    const res = await negotiateCapabilities(client());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.extensions).toEqual({});
    expect(res.value.features.formPost).toBe(false);
    expect(res.value.permissions.download).toBe(false);
  });

  it('stops on invalid credentials without loading the user', async () => {
    let userCalls = 0;
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), () => HttpResponse.json(extensions([]))),
      http.get(restUrl('ping'), () => HttpResponse.json(failedEnvelope(40, 'Wrong'))),
      http.get(restUrl('getUser'), () => {
        userCalls += 1;
        return HttpResponse.json(user({}));
      }),
    );
    expect(await negotiateCapabilities(client())).toEqual(err({ kind: 'auth', code: 40 }));
    expect(userCalls).toBe(0);
  });

  it('refuses api key auth when the server does not announce the extension', async () => {
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), () =>
        HttpResponse.json(extensions(['formPost'])),
      ),
    );
    const res = await negotiateCapabilities(client({ kind: 'apiKey', apiKey: 'k' }));
    expect(res).toEqual(err({ kind: 'unsupported', feature: 'apiKeyAuthentication' }));
  });

  it('identifies the user with tokenInfo for api keys', async () => {
    const seen: string[] = [];
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), () =>
        HttpResponse.json(extensions(['apiKeyAuthentication'])),
      ),
      http.get(restUrl('ping'), () => HttpResponse.json(okEnvelope({}))),
      http.get(restUrl('tokenInfo'), () =>
        HttpResponse.json(okEnvelope({ tokenInfo: { username: 'ana' } })),
      ),
      http.get(restUrl('getUser'), ({ request }) => {
        seen.push(new URL(request.url).searchParams.get('username') ?? '');
        return HttpResponse.json(user({ streamRole: true, downloadRole: true }));
      }),
    );
    const res = await negotiateCapabilities(client({ kind: 'apiKey', apiKey: 'k' }));
    expect(seen).toEqual(['ana']);
    expect(res.ok && res.value.features.apiKeyAuth).toBe(true);
    expect(res.ok && res.value.username).toBe('ana');
  });

  it('disables download and share (but not streaming) when permissions cannot be confirmed', async () => {
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), () => HttpResponse.json(extensions([]))),
      http.get(restUrl('ping'), () => HttpResponse.json(okEnvelope({}))),
      http.get(restUrl('getUser'), () => HttpResponse.json(failedEnvelope(50, 'not allowed'))),
    );
    const res = await negotiateCapabilities(client());
    expect(res.ok && res.value.permissions).toEqual({
      stream: true,
      download: false,
      share: false,
    });
  });
});
