import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SERVER_BASE_URL, restUrl } from '../../../tests/fixtures/msw';
import { failedEnvelope, okEnvelope } from '../../../tests/fixtures/subsonic';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { LyricsApi, selectLyrics } from './lyrics';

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

const api = new LyricsApi(
  new SubsonicClient({
    baseUrl: SERVER_BASE_URL,
    auth: { kind: 'apiKey', apiKey: 'k' },
    transport: new FetchTransport(),
    sleep: () => Promise.resolve(),
  }),
);

const synced = {
  lang: 'en',
  synced: true,
  offset: 100,
  line: [
    { start: 3001, value: 'twisting me around' },
    { start: 0, value: 'bugging me' },
    { start: 2000, value: 'grating me' },
  ],
};
const plain = { lang: 'pt', synced: false, line: [{ value: 'primeira' }, { value: 'segunda' }] };

describe('selectLyrics', () => {
  it('sorts synced lines by start time and applies the offset (positive = sooner)', () => {
    const lyrics = selectLyrics([synced]);
    expect(lyrics).toEqual({
      synced: true,
      lang: 'en',
      lines: [
        { startMs: 0, text: 'bugging me' },
        { startMs: 1900, text: 'grating me' },
        { startMs: 2901, text: 'twisting me around' },
      ],
    });
  });

  it('applies negative offsets (later) and never goes below zero', () => {
    const lyrics = selectLyrics([{ ...synced, offset: -500 }]);
    expect(lyrics?.lines.map((l) => l.startMs)).toEqual([500, 2500, 3501]);
    expect(
      selectLyrics([{ ...synced, offset: 5000 }])?.lines.every((l) => (l.startMs ?? -1) >= 0),
    ).toBe(true);
  });

  it('keeps equal timestamps in their original order (stable)', () => {
    const lyrics = selectLyrics([
      {
        lang: 'en',
        synced: true,
        line: [
          { start: 1, value: 'a' },
          { start: 1, value: 'b' },
        ],
      },
    ]);
    expect(lyrics?.lines.map((l) => l.text)).toEqual(['a', 'b']);
  });

  it('prefers synced lyrics, then the preferred language', () => {
    expect(selectLyrics([plain, synced])?.synced).toBe(true);
    const a = { ...plain, lang: 'en' };
    expect(selectLyrics([plain, a], 'en')?.lang).toBe('en');
    expect(selectLyrics([plain, a])?.lang).toBe('pt');
  });

  it('shows plain text when synced lines carry no timestamps', () => {
    const lyrics = selectLyrics([
      { lang: 'xxx', synced: true, line: [{ value: 'x' }, { value: 'y' }] },
    ]);
    expect(lyrics).toEqual({ synced: false, lang: 'xxx', lines: [{ text: 'x' }, { text: 'y' }] });
  });

  it('returns null without usable lines', () => {
    expect(selectLyrics([])).toBeNull();
    expect(selectLyrics([{ lang: 'en', synced: false, line: [] }])).toBeNull();
  });
});

describe('LyricsApi', () => {
  it('loads lyrics by song id', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('getLyricsBySongId'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(okEnvelope({ lyricsList: { structuredLyrics: [plain] } }));
      }),
    );
    const res = await api.getLyrics({ songId: 's1', artist: 'A', title: 'T' });
    expect(seen[0]?.get('id')).toBe('s1');
    expect(seen[0]?.has('enhanced')).toBe(false);
    expect(res.ok && res.value?.lines).toHaveLength(2);
  });

  it('treats an empty lyrics list as no lyrics', async () => {
    server.use(
      http.get(restUrl('getLyricsBySongId'), () =>
        HttpResponse.json(okEnvelope({ lyricsList: {} })),
      ),
    );
    expect(await api.getLyrics({ songId: 's1' })).toEqual({ ok: true, value: null });
  });

  it('falls back to the legacy endpoint only when the modern one is unavailable', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(restUrl('getLyricsBySongId'), () => new HttpResponse(null, { status: 404 })),
      http.get(restUrl('getLyrics'), ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(okEnvelope({ lyrics: { value: 'linha 1\nlinha 2' } }));
      }),
    );
    const res = await api.getLyrics({ songId: 's1', artist: 'Aurora', title: 'Faixa' });
    expect([seen[0]?.get('artist'), seen[0]?.get('title')]).toEqual(['Aurora', 'Faixa']);
    expect(res.ok && res.value).toEqual({
      synced: false,
      lang: 'und',
      lines: [{ text: 'linha 1' }, { text: 'linha 2' }],
    });
  });

  it('does not use the legacy endpoint without artist and title', async () => {
    server.use(
      http.get(restUrl('getLyricsBySongId'), () => new HttpResponse(null, { status: 404 })),
    );
    expect(await api.getLyrics({ songId: 's1' })).toEqual({ ok: true, value: null });
  });

  it('reports real failures instead of hiding them', async () => {
    server.use(http.get(restUrl('getLyricsBySongId'), () => HttpResponse.json(failedEnvelope(40))));
    expect(await api.getLyrics({ songId: 's1', artist: 'a', title: 't' })).toEqual({
      ok: false,
      error: { kind: 'auth', code: 40 },
    });
  });
});
