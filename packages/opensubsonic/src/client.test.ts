import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { failedEnvelope, okEnvelope } from '../../../tests/fixtures/subsonic';
import { md5Hex } from './auth';
import { SubsonicClient, type ClientOptions } from './client';
import { FetchTransport } from './fetch-transport';
import { redactUrl } from './redact';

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

const fixedSalt = Uint8Array.from([
  0xc1, 0x9b, 0x2d, 0x00, 0x01, 0x02, 0x03, 0x04, 5, 6, 7, 8, 9, 10, 11, 12,
]);

function makeClient(overrides: Partial<ClientOptions> = {}): {
  client: SubsonicClient;
  sleeps: number[];
} {
  const sleeps: number[] = [];
  const client = new SubsonicClient({
    baseUrl: SERVER_BASE_URL,
    auth: { kind: 'password', username: 'test', password: 'sesame' },
    transport: new FetchTransport(),
    randomBytes: () => fixedSalt,
    now: () => Date.parse('2026-12-15T12:00:00Z'),
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    random: () => 0.5,
    ...overrides,
  });
  return { client, sleeps };
}

function capture(endpoint: string, status = 200, body: unknown = okEnvelope({})) {
  const seen: { url: URL; body: string; method: string }[] = [];
  server.use(
    http.all(restUrl(endpoint), async ({ request }) => {
      seen.push({ url: new URL(request.url), body: await request.text(), method: request.method });
      return HttpResponse.json(body as object, { status });
    }),
  );
  return seen;
}

describe('md5 compatibility hash', () => {
  it('matches the documented Subsonic token vector', () => {
    expect(md5Hex('sesame' + 'c19b2d')).toBe('26719a1196d2a940705a59634eb18eab');
  });
});

describe('authentication parameters', () => {
  it('uses user, salt and token for password auth and never the clear password', async () => {
    const seen = capture('ping');
    const { client } = makeClient();
    await client.call('ping', []);
    const q = seen[0]?.url.searchParams;
    expect(q?.get('u')).toBe('test');
    expect(q?.get('s')).toBe('c19b2d000102030405060708090a0b0c');
    expect(q?.get('t')).toBe(md5Hex(`sesame${q?.get('s') ?? ''}`));
    expect(q?.has('p')).toBe(false);
    expect(q?.has('apiKey')).toBe(false);
    expect(seen[0]?.url.toString()).not.toContain('sesame');
  });

  it('sends only the api key for key auth', async () => {
    const seen = capture('ping');
    const { client } = makeClient({ auth: { kind: 'apiKey', apiKey: 'key-123' } });
    await client.call('ping', []);
    const q = seen[0]?.url.searchParams;
    expect(q?.get('apiKey')).toBe('key-123');
    for (const forbidden of ['u', 's', 't', 'p']) expect(q?.has(forbidden)).toBe(false);
  });

  it('adds the constant protocol parameters and preserves the subpath', async () => {
    const seen = capture('ping');
    await makeClient().client.call('ping', []);
    const q = seen[0]?.url.searchParams;
    expect(seen[0]?.url.pathname).toBe('/navidrome/rest/ping.view');
    expect([q?.get('v'), q?.get('c'), q?.get('f')]).toEqual(['1.16.1', 'MuriMusic', 'json']);
  });

  it('uses a fresh salt for every request', async () => {
    let call = 0;
    const seen = capture('ping');
    const { client } = makeClient({
      randomBytes: () => Uint8Array.from({ length: 16 }, () => ++call),
    });
    await client.call('ping', []);
    await client.call('ping', []);
    expect(seen[0]?.url.searchParams.get('s')).not.toBe(seen[1]?.url.searchParams.get('s'));
  });
});

describe('request encoding', () => {
  it('encodes reserved characters and repeats ids', async () => {
    const seen = capture('getSong');
    await makeClient().client.call('getSong', [
      ['id', ['artist-α', 'a&b', 'a&b']],
      ['query', '50% +?#'],
    ]);
    const q = seen[0]?.url.searchParams;
    expect(q?.getAll('id')).toEqual(['artist-α', 'a&b', 'a&b']);
    expect(q?.get('query')).toBe('50% +?#');
  });

  it('posts specific parameters in the form body and keeps common ones in the query', async () => {
    const seen = capture('updatePlaylist');
    await makeClient().client.call(
      'updatePlaylist',
      [
        ['playlistId', 'p1'],
        ['songIdToAdd', ['a', 'b']],
      ],
      {
        method: 'POST',
      },
    );
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.body).toBe('playlistId=p1&songIdToAdd=a&songIdToAdd=b');
    expect(seen[0]?.url.searchParams.get('v')).toBe('1.16.1');
    expect(seen[0]?.url.searchParams.has('playlistId')).toBe(false);
  });
});

describe('response envelopes', () => {
  it('returns the unwrapped response on success', async () => {
    capture('ping', 200, okEnvelope({ extra: { a: 1 } }));
    const res = await makeClient().client.call('ping', []);
    expect(res.ok && res.value['extra']).toEqual({ a: 1 });
  });

  it.each([
    [40, { kind: 'auth', code: 40 }],
    [44, { kind: 'auth', code: 44 }],
    [41, { kind: 'incompatible_auth', code: 41 }],
    [42, { kind: 'incompatible_auth', code: 42 }],
    [43, { kind: 'incompatible_auth', code: 43 }],
    [50, { kind: 'permission', code: 50 }],
    [70, { kind: 'not_found', code: 70 }],
    [0, { kind: 'protocol', detail: 'api_error_0' }],
    [10, { kind: 'protocol', detail: 'api_error_10' }],
    [60, { kind: 'protocol', detail: 'api_error_60' }],
  ])('maps api error %i delivered with HTTP 200', async (code, expected) => {
    capture('ping', 200, failedEnvelope(code, 'x'));
    expect(await makeClient().client.call('ping', [])).toEqual(err(expected));
  });

  it('rejects bodies that are not subsonic envelopes', async () => {
    server.use(
      http.get(restUrl('ping'), () => new HttpResponse('<html>oops</html>', { status: 200 })),
    );
    expect(await makeClient().client.call('ping', [])).toEqual(
      err({ kind: 'protocol', detail: 'invalid_json' }),
    );
    server.use(http.get(restUrl('ping'), () => HttpResponse.json({ hello: 1 })));
    expect(await makeClient().client.call('ping', [])).toEqual(
      err({ kind: 'protocol', detail: 'invalid_envelope' }),
    );
  });
});

describe('http status handling', () => {
  it.each([
    [400, { kind: 'protocol', detail: 'invalid_request' }],
    [405, { kind: 'protocol', detail: 'invalid_request' }],
    [404, { kind: 'unsupported', feature: 'ping' }],
    [410, { kind: 'unsupported', feature: 'ping' }],
    [501, { kind: 'unsupported', feature: 'ping' }],
    [401, { kind: 'auth', code: 401 }],
    [403, { kind: 'permission' }],
  ])('maps HTTP %i', async (status, expected) => {
    capture('ping', status, {});
    expect(await makeClient().client.call('ping', [])).toEqual(err(expected));
  });

  it('retries idempotent reads on 5xx at most twice with backoff', async () => {
    const seen = capture('ping', 503, {});
    const { client, sleeps } = makeClient();
    expect(await client.call('ping', [])).toEqual(err({ kind: 'server', status: 503 }));
    expect(seen).toHaveLength(3);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[1] ?? 0).toBeGreaterThan(sleeps[0] ?? 0);
  });

  it('recovers when a retry succeeds', async () => {
    let n = 0;
    server.use(
      http.get(restUrl('ping'), () =>
        ++n < 2 ? new HttpResponse(null, { status: 502 }) : HttpResponse.json(okEnvelope({})),
      ),
    );
    expect((await makeClient().client.call('ping', [])).ok).toBe(true);
    expect(n).toBe(2);
  });

  it('never retries mutations blindly', async () => {
    const seen = capture('createPlaylist', 503, {});
    const { client } = makeClient();
    const res = await client.call('createPlaylist', [['name', 'x']], {
      method: 'POST',
      idempotent: false,
    });
    expect(res).toEqual(err({ kind: 'server', status: 503 }));
    expect(seen).toHaveLength(1);
  });

  it('honors Retry-After in seconds', async () => {
    let n = 0;
    server.use(
      http.get(restUrl('ping'), () =>
        ++n < 2
          ? new HttpResponse(null, { status: 429, headers: { 'Retry-After': '7' } })
          : HttpResponse.json(okEnvelope({})),
      ),
    );
    const { client, sleeps } = makeClient();
    expect((await client.call('ping', [])).ok).toBe(true);
    expect(sleeps[0]).toBe(7000);
  });

  it('honors Retry-After as an HTTP date and exposes it when giving up', async () => {
    server.use(
      http.get(
        restUrl('ping'),
        () =>
          new HttpResponse(null, {
            status: 429,
            headers: { 'Retry-After': 'Tue, 15 Dec 2026 12:00:30 GMT' },
          }),
      ),
    );
    const { client, sleeps } = makeClient();
    const res = await client.call('ping', []);
    expect(res).toEqual(err({ kind: 'rate_limited', retryAfterMs: 30_000 }));
    expect(sleeps[0]).toBe(30_000);
  });

  it('does not retry cancellation or auth failures', async () => {
    const seen = capture('ping', 200, failedEnvelope(40, 'bad'));
    await makeClient().client.call('ping', []);
    expect(seen).toHaveLength(1);
    const controller = new AbortController();
    controller.abort();
    expect(await makeClient().client.call('ping', [], { signal: controller.signal })).toEqual(
      err({ kind: 'cancelled' }),
    );
  });
});

describe('redaction', () => {
  it('masks credentials in urls', () => {
    const url =
      'https://x.test/rest/ping.view?v=1.16.1&u=ana&s=abc&t=def&p=secret&apiKey=k&id=song-1';
    const red = redactUrl(url);
    expect(red).not.toMatch(/ana|abc|def|secret|apiKey=k/);
    expect(red).toContain('id=song-1');
    expect(red).toContain('u=REDACTED');
  });

  it('masks user info and keeps invalid input safe', () => {
    expect(redactUrl('https://ana:pw@x.test/a')).not.toContain('pw');
    expect(redactUrl('not a url t=abc')).toBe('[unparseable-url]');
  });
});
