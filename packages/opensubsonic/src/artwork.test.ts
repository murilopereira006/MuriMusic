import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { coverPng } from '../../../tests/fixtures/cover';
import { SUBSONIC_XML_ERROR } from '../../../tests/fixtures/audio';
import { ArtworkApi } from './artwork';
import { SubsonicClient } from './client';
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

const transport = new FetchTransport();
const client = new SubsonicClient({
  baseUrl: SERVER_BASE_URL,
  auth: { kind: 'apiKey', apiKey: 'k' },
  transport,
  sleep: () => Promise.resolve(),
});
const api = new ArtworkApi(client, transport);

describe('cover art', () => {
  it('requests the opaque cover id at the requested size and returns the bytes', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('getCoverArt'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return new HttpResponse(coverPng(), { headers: { 'Content-Type': 'image/png' } });
      }),
    );
    const res = await api.fetchCoverArt('cover:opaque', { size: 256 });
    expect([seen[0]?.get('id'), seen[0]?.get('size'), seen[0]?.get('square')]).toEqual([
      'cover:opaque',
      '256',
      'true',
    ]);
    expect(res.ok && res.value.mime).toBe('image/png');
    expect(res.ok && res.value.bytes.length).toBe(coverPng().length);
  });

  it('detects error documents delivered with HTTP 200 instead of an image', async () => {
    server.use(
      http.get(
        restUrl('getCoverArt'),
        () => new HttpResponse(SUBSONIC_XML_ERROR, { headers: { 'Content-Type': 'text/xml' } }),
      ),
    );
    expect(await api.fetchCoverArt('x')).toEqual(err({ kind: 'not_found', code: 70 }));
  });

  it('rejects non image payloads even when mislabeled', async () => {
    server.use(
      http.get(
        restUrl('getCoverArt'),
        () => new HttpResponse('<html></html>', { headers: { 'Content-Type': 'image/png' } }),
      ),
    );
    expect(await api.fetchCoverArt('x')).toEqual(err({ kind: 'protocol', detail: 'not_an_image' }));
  });

  it('maps a missing cover to not found', async () => {
    server.use(http.get(restUrl('getCoverArt'), () => new HttpResponse(null, { status: 404 })));
    expect(await api.fetchCoverArt('x')).toEqual(err({ kind: 'not_found' }));
  });

  it('refuses oversized images', async () => {
    const big = new Uint8Array(64);
    big.set(coverPng().slice(0, 8));
    server.use(
      http.get(
        restUrl('getCoverArt'),
        () => new HttpResponse(big, { headers: { 'Content-Type': 'image/png' } }),
      ),
    );
    const small = new ArtworkApi(client, transport, { maxBytes: 16 });
    expect(await small.fetchCoverArt('x')).toEqual(err({ kind: 'protocol', detail: 'too_large' }));
  });

  it('limits concurrent image requests to four', async () => {
    let active = 0;
    let peak = 0;
    server.use(
      http.get(restUrl('getCoverArt'), async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active -= 1;
        return new HttpResponse(coverPng(), { headers: { 'Content-Type': 'image/png' } });
      }),
    );
    await Promise.all(Array.from({ length: 10 }, (_, i) => api.fetchCoverArt(`c${String(i)}`)));
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1);
  });

  it('can be cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await api.fetchCoverArt('x', { signal: controller.signal })).toEqual(
      err({ kind: 'cancelled' }),
    );
  });
});

describe('ephemeral authenticated urls', () => {
  it('builds a fresh signed url without exposing it as persistent state', () => {
    const a = client.buildUrl('getCoverArt', [['id', 'c1']]);
    const b = client.buildUrl('getCoverArt', [['id', 'c1']]);
    expect(a).toContain('/navidrome/rest/getCoverArt.view?');
    expect(a).toContain('apiKey=k');
    expect(a).toContain('id=c1');
    expect(a).not.toBe('');
    expect(b).toBe(a); // api key auth is deterministic; password auth salts per call
  });
});
