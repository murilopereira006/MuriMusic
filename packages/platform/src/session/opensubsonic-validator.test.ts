import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { FetchTransport } from '@murimusic/opensubsonic';
import { SERVER_BASE_URL, restUrl } from '../../../../tests/fixtures/msw';
import { failedEnvelope, okEnvelope } from '../../../../tests/fixtures/subsonic';
import { OpenSubsonicValidator } from './opensubsonic-validator';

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

const validator = new OpenSubsonicValidator({
  transport: new FetchTransport(),
  sleep: () => Promise.resolve(),
});

describe('OpenSubsonicValidator', () => {
  it('returns the account name and capabilities reported by the server', async () => {
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), () =>
        HttpResponse.json(okEnvelope({ openSubsonicExtensions: [] })),
      ),
      http.get(restUrl('ping'), () => HttpResponse.json(okEnvelope({}))),
      http.get(restUrl('getUser'), () =>
        HttpResponse.json(
          okEnvelope({ user: { username: 'ana', streamRole: true, downloadRole: true } }),
        ),
      ),
    );
    const res = await validator.validate({
      baseUrl: SERVER_BASE_URL,
      credentials: { kind: 'password', username: 'ana', password: 'pw' },
    });
    expect(res.ok && res.value.username).toBe('ana');
    expect(res.ok && res.value.capabilities.permissions.download).toBe(true);
  });

  it('propagates credential errors', async () => {
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), () =>
        HttpResponse.json(okEnvelope({ openSubsonicExtensions: [] })),
      ),
      http.get(restUrl('ping'), () => HttpResponse.json(failedEnvelope(40, 'nope'))),
    );
    const res = await validator.validate({
      baseUrl: SERVER_BASE_URL,
      credentials: { kind: 'password', username: 'ana', password: 'bad' },
    });
    expect(res).toEqual(err({ kind: 'auth', code: 40 }));
  });

  it('fails when the account cannot be identified', async () => {
    server.use(
      http.get(restUrl('getOpenSubsonicExtensions'), () =>
        HttpResponse.json(
          okEnvelope({ openSubsonicExtensions: [{ name: 'apiKeyAuthentication', versions: [1] }] }),
        ),
      ),
      http.get(restUrl('ping'), () => HttpResponse.json(okEnvelope({}))),
      http.get(restUrl('tokenInfo'), () => HttpResponse.json(failedEnvelope(50))),
    );
    const res = await validator.validate({
      baseUrl: SERVER_BASE_URL,
      credentials: { kind: 'apiKey', apiKey: 'k' },
    });
    expect(res).toEqual(err({ kind: 'protocol', detail: 'account_unidentified' }));
  });
});
