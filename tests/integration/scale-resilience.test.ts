import { ok, type Quality, type Track } from '../../packages/core/src/index';
import {
  MediaManifest,
  OfflineLibrary,
  DownloadScheduler,
  CacheManager,
} from '../../packages/offline/src/index';
import { MemoryMediaFiles } from '../../packages/offline/src/testing';
import { AtomicJsonStore } from '../../packages/storage/src/index';
import { MemoryFileSystem } from '../../packages/storage/src/testing';
import { describe, expect, it } from 'vitest';

const SCOPE = { serverId: 'https://music.example.test', accountId: 'ana' };
const track = (i: number): Track => ({
  id: `t${String(i)}`,
  title: `Faixa ${String(i)} ${i % 7 === 0 ? 'Café' : 'Comum'}`,
  artist: `Artista ${String(i % 500)}`,
  album: `Álbum ${String(i % 4000)}`,
  albumId: `al${String(i % 4000)}`,
  durationMs: 180_000,
});

describe('scale', () => {
  it('searches a 50 000 track offline library quickly and returns a bounded result', async () => {
    const store = new AtomicJsonStore(new MemoryFileSystem(), 'o');
    const manifest = await MediaManifest.open(store, SCOPE);
    const library = await OfflineLibrary.open({
      store,
      scope: SCOPE,
      files: new MemoryMediaFiles(),
      dir: 'media',
    });
    if (!manifest.ok || !library.ok) throw new Error('open failed');
    const tracks = Array.from({ length: 50_000 }, (_, i) => track(i));
    for (const t of tracks) {
      manifest.value.addArtifactInMemory({
        trackId: t.id,
        quality: 'normal',
        fileName: `${t.id}.mp3`,
        sizeBytes: 1,
        checksum: 'x',
      });
    }
    await library.value.upsertTracks(tracks);

    const started = performance.now();
    const results = library.value.search('cafe artista 7', manifest.value);
    const elapsed = performance.now() - started;
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThanOrEqual(200);
    expect(elapsed).toBeLessThan(1500);
    expect(library.value.albums(manifest.value)).toHaveLength(4000);
  }, 60_000);

  it('handles a 5 000 artifact manifest: persist, reopen, garbage collect and LRU', async () => {
    const store = new AtomicJsonStore(new MemoryFileSystem(), 'o');
    const files = new MemoryMediaFiles();
    const opened = await MediaManifest.open(store, SCOPE);
    if (!opened.ok) throw new Error('open failed');
    for (let i = 0; i < 5000; i += 1) {
      const fileName = `${String(i)}.mp3`;
      await files.open(`media/${fileName}`, 'truncate').then((s) => s.write(new Uint8Array(10)));
      opened.value.addArtifactInMemory({
        trackId: `t${String(i)}`,
        quality: 'normal',
        fileName,
        sizeBytes: 10,
        checksum: 'x',
        lastAccessMs: i,
      });
    }
    await opened.value.setReference('album:a', ['t0', 't1']);
    const cache = new CacheManager({
      manifest: opened.value,
      files,
      dir: 'media',
      playingTrackIds: () => new Set(['t2']),
    });
    const evicted = await cache.enforce(1000);
    expect(opened.value.list().length).toBeLessThanOrEqual(1000 / 10 + 3);
    expect(opened.value.find('t0', 'normal')).not.toBeNull();
    expect(opened.value.find('t2', 'normal')).not.toBeNull();
    expect(evicted.length).toBeGreaterThan(4800);
    const reopened = await MediaManifest.open(store, SCOPE);
    expect(reopened.ok && reopened.value.list().length).toBe(opened.value.list().length);
  }, 60_000);

  it('drains 1 000 queued downloads with at most two at a time', async () => {
    const files = new MemoryMediaFiles();
    let active = 0;
    let peak = 0;
    const scheduler = await DownloadScheduler.open({
      store: new AtomicJsonStore(new MemoryFileSystem(), 'o'),
      scope: SCOPE,
      files,
      dir: 'media',
      transfer: {
        async download({ destPath }) {
          active += 1;
          peak = Math.max(peak, active);
          await Promise.resolve();
          await Promise.resolve();
          const sink = await files.open(destPath, 'truncate');
          await sink.write(new Uint8Array(4));
          active -= 1;
          return ok({ status: 200, contentType: 'audio/mpeg', totalBytes: 4, resumed: false });
        },
      },
      planUrl: () => ok('https://music.example.test/x'),
      finalize: () => Promise.resolve(ok(undefined)),
      sleep: () => Promise.resolve(),
      random: () => 0.5,
    });
    if (!scheduler.ok) throw new Error('open failed');
    const quality: Quality = 'normal';
    await scheduler.value.enqueue(
      Array.from({ length: 1000 }, (_, i) => ({ trackId: `t${String(i)}`, quality })),
    );
    await scheduler.value.idle();
    expect(scheduler.value.jobs()).toHaveLength(0);
    expect(peak).toBeLessThanOrEqual(2);
  }, 60_000);
});

describe('resilience', () => {
  it('restores a durable queue after a simulated crash in the middle of writes', async () => {
    const fs = new MemoryFileSystem();
    const mk = () =>
      DownloadScheduler.open({
        store: new AtomicJsonStore(fs, 'o'),
        scope: SCOPE,
        files: new MemoryMediaFiles(),
        dir: 'media',
        transfer: { download: () => new Promise(() => undefined) },
        planUrl: () => ok('https://music.example.test/x'),
        finalize: () => Promise.resolve(ok(undefined)),
        sleep: () => Promise.resolve(),
        random: () => 0.5,
      });
    const first = await mk();
    if (!first.ok) throw new Error('open failed');
    await first.value.enqueue([
      { trackId: 'a', quality: 'normal' },
      { trackId: 'b', quality: 'normal' },
      { trackId: 'c', quality: 'normal' },
    ]);
    fs.crashAfterMutations(0);
    await first.value.enqueue([{ trackId: 'd', quality: 'normal' }]).catch(() => undefined);
    fs.recover();
    const second = await mk();
    if (!second.ok) throw new Error('reopen failed');
    const ids = second.value
      .jobs()
      .map((j) => j.trackId)
      .sort();
    expect(ids).toEqual(['a', 'b', 'c']);
    expect(second.value.jobs().every((j) => j.state === 'queued' || j.state === 'running')).toBe(
      true,
    );
  });
});
