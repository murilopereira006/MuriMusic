import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { flacStub, silentMp3, sineWav, zipStub } from './audio';
import { coverPng } from './cover';
import { SERVER_BASE_URL, restUrl } from './msw';
import { catalog, failedEnvelope, okEnvelope } from './subsonic';

describe('synthetic audio fixtures', () => {
  it('generates deterministic MP3 frames at the requested bitrate', () => {
    const a = silentMp3({ bitrateKbps: 128, durationMs: 1000 });
    const b = silentMp3({ bitrateKbps: 128, durationMs: 1000 });
    expect(a).toEqual(b);
    // ID3v2 header followed by MPEG-1 Layer III sync word.
    expect(new TextDecoder().decode(a.slice(0, 3))).toBe('ID3');
    expect(a[10]).toBe(0xff);
    expect((a[11] ?? 0) & 0xe0).toBe(0xe0);
    const payload = a.length - 10;
    expect(payload / 1000).toBeCloseTo(128_000 / 8 / 1000, -1);
  });

  it('scales size with bitrate', () => {
    const low = silentMp3({ bitrateKbps: 96, durationMs: 2000 }).length;
    const high = silentMp3({ bitrateKbps: 256, durationMs: 2000 }).length;
    expect(high).toBeGreaterThan(low * 2);
  });

  it('rejects unsupported bitrates', () => {
    expect(() => silentMp3({ bitrateKbps: 100, durationMs: 1000 })).toThrow(/bitrate/);
  });

  it('provides signatures for formats that must be rejected', () => {
    expect(new TextDecoder().decode(flacStub().slice(0, 4))).toBe('fLaC');
    expect(zipStub()[0]).toBe(0x50);
    expect(new TextDecoder().decode(sineWav({ durationMs: 100 }).slice(0, 4))).toBe('RIFF');
  });

  it('provides an original cover image', () => {
    expect(Array.from(coverPng().slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});

describe('subsonic envelope fixtures', () => {
  it('wraps payloads in the literal subsonic-response key', () => {
    const env = okEnvelope({ ping: {} });
    expect(env['subsonic-response'].status).toBe('ok');
    expect(env['subsonic-response'].version).toBe('1.16.1');
  });

  it('builds failed envelopes with code and message', () => {
    const env = failedEnvelope(40, 'Wrong username or password');
    expect(env['subsonic-response'].status).toBe('failed');
    expect(env['subsonic-response'].error).toEqual({
      code: 40,
      message: 'Wrong username or password',
    });
  });

  it('exposes a synthetic catalog with unicode and duplicate-safe ids', () => {
    expect(catalog.songs.length).toBeGreaterThan(3);
    expect(catalog.artists.some((a) => a.id === 'artist-α')).toBe(true);
    expect(new Set(catalog.songs.map((s) => s.id)).size).toBe(catalog.songs.length);
  });
});

describe('msw fixture server', () => {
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

  it('builds rest urls preserving subpath', () => {
    expect(restUrl('ping')).toBe(`${SERVER_BASE_URL}/rest/ping.view`);
  });

  it('serves handlers registered for rest endpoints', async () => {
    server.use(http.get(restUrl('ping'), () => HttpResponse.json(okEnvelope({}))));
    const res = await fetch(`${restUrl('ping')}?f=json`);
    const body = (await res.json()) as { 'subsonic-response': { status: string } };
    expect(body['subsonic-response'].status).toBe('ok');
  });
});
