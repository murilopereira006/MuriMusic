import { err, ok, type AppError, type Result, type Track } from '@murimusic/core';
import {
  SubsonicClient,
  type BinaryRequest,
  type BinaryResponse,
  type BinaryTransport,
  type HttpTransport,
} from '@murimusic/opensubsonic';
import { MemoryMediaFiles } from '@murimusic/offline/testing';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { describe, expect, it } from 'vitest';
import { silentMp3 } from '../../../../tests/fixtures/audio';
import {
  DownloadsService,
  type DownloadsKeyValue,
  type DownloadsServiceDeps,
} from './downloads-service';

const SCOPE = { serverId: 'https://music.example.test', accountId: 'ana' };
const mp3 = silentMp3({ bitrateKbps: 128, durationMs: 300 });
const tracks: Track[] = [
  { id: 'a', title: 'Alfa', artist: 'Ana', album: 'Disco', albumId: 'al', coverArt: 'c' },
  { id: 'b', title: 'Beta', artist: 'Ana', album: 'Disco', albumId: 'al', coverArt: 'c' },
];

const unusedHttp: HttpTransport = { send: () => Promise.resolve(err({ kind: 'network' })) };

class FakeBinary implements BinaryTransport {
  readonly urls: string[] = [];
  respond: (req: BinaryRequest) => Result<BinaryResponse, AppError> = () =>
    ok({
      status: 200,
      headers: { 'content-type': 'audio/mpeg' },
      body: new ReadableStream({
        start(c) {
          c.enqueue(mp3);
          c.close();
        },
      }),
    });
  open(request: BinaryRequest): Promise<Result<BinaryResponse, AppError>> {
    this.urls.push(request.url);
    return Promise.resolve(this.respond(request));
  }
}

function memoryKv(): DownloadsKeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

async function setup(
  options: {
    download?: boolean;
    kv?: DownloadsKeyValue;
    lyrics?: DownloadsServiceDeps['fetchLyrics'];
  } = {},
) {
  const client = new SubsonicClient({
    baseUrl: SCOPE.serverId,
    auth: { kind: 'apiKey', apiKey: 'k' },
    transport: unusedHttp,
  });
  const files = new MemoryMediaFiles();
  const binary = new FakeBinary();
  const created = await DownloadsService.create({
    store: new AtomicJsonStore(new MemoryFileSystem(), 'o'),
    scope: SCOPE,
    files,
    binary,
    dir: 'media',
    client: () => client,
    canDownload: () => options.download ?? true,
    prefs: options.kv ?? memoryKv(),
    playingTrackIds: () => new Set(),
    sleep: () => Promise.resolve(),
    ...(options.lyrics === undefined ? {} : { fetchLyrics: options.lyrics }),
  });
  if (!created.ok) throw new Error('create failed');
  return { service: created.value, files, binary };
}

describe('DownloadsService', () => {
  it('downloads an album, tracks progress and exposes it as offline media', async () => {
    const { service, files, binary } = await setup();
    const result = await service.download({ kind: 'album', id: 'al' }, tracks);
    expect(result.ok).toBe(true);
    await service.settled();
    expect(service.getView().collections['album:al']).toEqual({ downloaded: 2, total: 2 });
    expect(binary.urls).toHaveLength(2);
    expect(binary.urls[0]).toContain('/rest/download.view');
    expect(binary.urls[0]).toContain('bitrate=128');
    expect([...files.files.keys()].filter((k) => k.endsWith('.mp3'))).toHaveLength(2);
    expect(service.downloadedAlbums()).toEqual([
      expect.objectContaining({ albumId: 'al', name: 'Disco', trackCount: 2 }),
    ]);
    expect(service.searchTracks('alf').map((t) => t.id)).toEqual(['a']);
  });

  it('refuses to download without the download permission and starts nothing', async () => {
    const { service, binary } = await setup({ download: false });
    const result = await service.download({ kind: 'album', id: 'al' }, tracks);
    expect(result).toEqual(err({ kind: 'permission' }));
    await service.settled();
    expect(binary.urls).toEqual([]);
  });

  it('does not store an error document as music', async () => {
    const { service, files, binary } = await setup();
    binary.respond = () =>
      ok({
        status: 200,
        headers: { 'content-type': 'text/xml' },
        body: new ReadableStream({
          start(c) {
            c.enqueue(
              new TextEncoder().encode('<?xml version="1.0"?><subsonic-response status="failed"/>'),
            );
            c.close();
          },
        }),
      });
    await service.download({ kind: 'album', id: 'al' }, tracks);
    await service.settled();
    expect([...files.files.keys()].filter((k) => k.endsWith('.mp3'))).toEqual([]);
    expect(service.getView().jobs.every((j) => j.state === 'failed')).toBe(true);
    expect(service.getView().collections['album:al']).toEqual({ downloaded: 0, total: 2 });
  });

  it('removing a collection deletes its files', async () => {
    const { service, files } = await setup();
    await service.download({ kind: 'album', id: 'al' }, tracks);
    await service.settled();
    await service.remove({ kind: 'album', id: 'al' });
    expect([...files.files.keys()].filter((k) => k.endsWith('.mp3'))).toEqual([]);
    expect(service.getView().collections).toEqual({});
  });

  it('persists quality and Wi-Fi preferences and downloads at the chosen quality', async () => {
    const kv = memoryKv();
    const first = await setup({ kv });
    first.service.setQuality('high');
    first.service.setWifiOnly(false);
    const second = await setup({ kv });
    expect(second.service.getView()).toMatchObject({ quality: 'high', wifiOnly: false });
    await second.service.download({ kind: 'track', id: 'a' }, [tracks[0] as Track]);
    await second.service.settled();
    expect(second.binary.urls[0]).toContain('bitrate=256');
  });

  it('notifies subscribers as the queue progresses', async () => {
    const { service } = await setup();
    let notifications = 0;
    service.subscribe(() => {
      notifications += 1;
    });
    await service.download({ kind: 'album', id: 'al' }, tracks);
    await service.settled();
    expect(notifications).toBeGreaterThan(1);
  });

  it('clears only the unpinned cache', async () => {
    const { service } = await setup();
    await service.download({ kind: 'track', id: 'a' }, [tracks[0] as Track]);
    await service.settled();
    await service.clearCache();
    expect(service.getView().usage.pinnedBytes).toBeGreaterThan(0);
  });

  it('stores lyrics with the download and ignores lyrics failures', async () => {
    const lyrics = { synced: false, lang: 'por', lines: [{ text: 'Oi' }] };
    const { service } = await setup({
      lyrics: (track) =>
        Promise.resolve(track.id === 'a' ? ok(lyrics) : err({ kind: 'server', status: 500 })),
    });
    const result = await service.download({ kind: 'album', id: 'al' }, tracks);
    expect(result.ok).toBe(true);
    await service.settled();
    expect(service.lyricsOf('a')).toEqual(lyrics);
    expect(service.lyricsOf('b')).toBeNull();
  });
});

it('resolves only complete local audio and rejects corrupted copies', async () => {
  const { service, files } = await setup();
  await service.download({ kind: 'album', id: 'al' }, tracks);
  await service.settled();
  const path = await service.localPath('a');
  expect(path).toMatch(/^media\/.*\.mp3$/);
  if (!path) throw new Error('missing path');
  files.files.set(path, new Uint8Array(mp3.length));
  expect(await service.localPath('a')).toBeNull();
});
