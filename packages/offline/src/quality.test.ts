import { describe, expect, it } from 'vitest';
import { SubsonicClient, FetchTransport } from '@murimusic/opensubsonic';
import { planDownload } from './quality';

const client = new SubsonicClient({
  baseUrl: 'https://s.test/navidrome',
  auth: { kind: 'apiKey', apiKey: 'k' },
  transport: new FetchTransport(),
});
const q = (url: string): URLSearchParams => new URL(url).searchParams;

describe('planDownload', () => {
  it.each([
    ['economical', '96'],
    ['normal', '128'],
    ['high', '256'],
  ] as const)('uses download with format=mp3&bitrate for %s', (quality, bitrate) => {
    const plan = planDownload(client, 'song-é', quality, {
      downloadAllowed: true,
      streamFallbackAllowed: false,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const p = q(plan.value.url);
    expect(new URL(plan.value.url).pathname).toBe('/navidrome/rest/download.view');
    expect([p.get('id'), p.get('format'), p.get('bitrate')]).toEqual(['song-é', 'mp3', bitrate]);
    expect(p.has('maxBitRate')).toBe(false);
    expect(plan.value.endpoint).toBe('download');
  });

  it('refuses to download without an explicit permission and never falls back to stream by itself', () => {
    expect(
      planDownload(client, 't', 'normal', { downloadAllowed: false, streamFallbackAllowed: false }),
    ).toEqual({
      ok: false,
      error: { kind: 'permission' },
    });
  });

  it('uses the stream fallback only when explicitly authorized', () => {
    const plan = planDownload(client, 't', 'high', {
      downloadAllowed: true,
      streamFallbackAllowed: true,
      useStreamFallback: true,
    });
    expect(plan.ok && new URL(plan.value.url).pathname.endsWith('/stream.view')).toBe(true);
    const p = plan.ok ? q(plan.value.url) : new URLSearchParams();
    expect([p.get('format'), p.get('maxBitRate')]).toEqual(['mp3', '256']);
    expect(
      planDownload(client, 't', 'high', {
        downloadAllowed: true,
        streamFallbackAllowed: false,
        useStreamFallback: true,
      }).ok,
    ).toBe(false);
  });

  it('never requests raw or the original format', () => {
    const plan = planDownload(client, 't', 'normal', {
      downloadAllowed: true,
      streamFallbackAllowed: true,
      useStreamFallback: true,
    });
    expect(plan.ok && plan.value.url).not.toContain('raw');
  });
});
