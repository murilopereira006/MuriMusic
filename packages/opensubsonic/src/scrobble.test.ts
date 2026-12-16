import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { failedEnvelope, okEnvelope } from '../../../tests/fixtures/subsonic';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { ScrobbleApi } from './scrobble';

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

const api = new ScrobbleApi(
  new SubsonicClient({
    baseUrl: SERVER_BASE_URL,
    auth: { kind: 'apiKey', apiKey: 'k' },
    transport: new FetchTransport(),
    sleep: () => Promise.resolve(),
  }),
);

function capture(response: () => Response = () => HttpResponse.json(okEnvelope({}))) {
  const seen: URLSearchParams[] = [];
  server.use(
    http.get(restUrl('scrobble'), ({ request }) => {
      seen.push(new URL(request.url).searchParams);
      return response();
    }),
  );
  return seen;
}

describe('now playing', () => {
  it('announces playback with submission=false and no time', async () => {
    const seen = capture();
    expect(await api.nowPlaying('song-é')).toEqual({ ok: true, value: { status: 'sent' } });
    expect(seen[0]?.get('id')).toBe('song-é');
    expect(seen[0]?.get('submission')).toBe('false');
    expect(seen[0]?.has('time')).toBe(false);
  });
});

describe('submission', () => {
  it('sends submission=true with the original listening time in epoch milliseconds', async () => {
    const seen = capture();
    const res = await api.submit('s1', 1_765_800_000_123);
    expect(res).toEqual({ ok: true, value: { status: 'sent' } });
    expect(seen[0]?.get('submission')).toBe('true');
    expect(seen[0]?.get('time')).toBe('1765800000123');
  });

  it('is never retried blindly: a lost reply is reported as uncertain after one request', async () => {
    const seen = capture(() => new HttpResponse(null, { status: 503 }));
    expect(await api.submit('s1', 1)).toEqual({ ok: true, value: { status: 'uncertain' } });
    expect(seen).toHaveLength(1);
  });

  it('treats timeouts and network loss as uncertain too', async () => {
    server.use(http.get(restUrl('scrobble'), () => HttpResponse.error()));
    expect(await api.submit('s1', 1)).toEqual({ ok: true, value: { status: 'uncertain' } });
  });

  it('surfaces definite failures so the journal can stop (auth) or drop (not found)', async () => {
    capture(() => HttpResponse.json(failedEnvelope(40)));
    expect(await api.submit('s1', 1)).toEqual(err({ kind: 'auth', code: 40 }));
    capture(() => HttpResponse.json(failedEnvelope(70)));
    expect(await api.submit('s1', 1)).toEqual(err({ kind: 'not_found', code: 70 }));
  });

  it('rejects invalid timestamps before sending', async () => {
    const seen = capture();
    expect(await api.submit('s1', -5)).toEqual(err({ kind: 'invalid_input', field: 'time' }));
    expect(await api.submit('s1', 1.5)).toEqual(err({ kind: 'invalid_input', field: 'time' }));
    expect(seen).toHaveLength(0);
  });
});
