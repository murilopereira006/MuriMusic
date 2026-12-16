import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { MediaManifest } from './manifest';
import { DEFAULT_CACHE_BUDGET_BYTES, CacheManager } from './cache';
import { MemoryMediaFiles } from './testing';

const SCOPE = { serverId: 'https://s.test', accountId: 'u' };
const MB = 1_000_000;

async function setup(playing: string[] = []) {
  const files = new MemoryMediaFiles();
  const opened = await MediaManifest.open(new AtomicJsonStore(new MemoryFileSystem(), 'o'), SCOPE);
  if (!opened.ok) throw new Error('manifest');
  const manifest = opened.value;
  const cache = new CacheManager({
    manifest,
    files,
    dir: 'media',
    playingTrackIds: () => new Set(playing),
  });
  const add = async (trackId: string, sizeBytes: number, lastAccessMs?: number) => {
    files.files.set(`media/${trackId}.mp3`, Uint8Array.from([1]));
    await manifest.addArtifact({
      trackId,
      quality: 'normal',
      fileName: `${trackId}.mp3`,
      sizeBytes,
      checksum: 'c',
      lastAccessMs,
    });
  };
  return { files, manifest, cache, add };
}

describe('CacheManager', () => {
  it('defaults to a 1 GB budget', () => {
    expect(DEFAULT_CACHE_BUDGET_BYTES).toBe(1_000_000_000);
  });

  it('evicts least recently used unpinned artifacts until under budget', async () => {
    const { cache, add, manifest, files } = await setup();
    await add('old', 400 * MB, 1);
    await add('mid', 400 * MB, 2);
    await add('new', 400 * MB, 3);
    const evicted = await cache.enforce(1_000 * MB);
    expect(evicted.map((a) => a.trackId)).toEqual(['old']);
    expect(manifest.find('old', 'normal')).toBeNull();
    expect(files.files.has('media/old.mp3')).toBe(false);
    expect(files.files.has('media/mid.mp3')).toBe(true);
  });

  it('never evicts pinned tracks and does not count them against the budget', async () => {
    const { cache, add, manifest } = await setup();
    await add('pinned', 900 * MB, 1);
    await add('cached', 500 * MB, 2);
    await manifest.setReference('album:a', ['pinned']);
    expect(await cache.enforce(600 * MB)).toEqual([]);
    expect(manifest.find('pinned', 'normal')).not.toBeNull();
  });

  it('never evicts the playing track even when it is the oldest', async () => {
    const { cache, add, manifest } = await setup(['old']);
    await add('old', 600 * MB, 1);
    await add('new', 600 * MB, 2);
    const evicted = await cache.enforce(700 * MB);
    expect(evicted.map((a) => a.trackId)).toEqual(['new']);
    expect(manifest.find('old', 'normal')).not.toBeNull();
  });

  it('treats artifacts that were never played as the oldest', async () => {
    const { cache, add } = await setup();
    await add('played', 600 * MB, 50);
    await add('unplayed', 600 * MB);
    const evicted = await cache.enforce(700 * MB);
    expect(evicted.map((a) => a.trackId)).toEqual(['unplayed']);
  });

  it('touching an artifact on playback protects it from eviction', async () => {
    const { cache, add, manifest } = await setup();
    await add('a', 600 * MB, 1);
    await add('b', 600 * MB, 2);
    await manifest.touch('a', 'normal', 10);
    const evicted = await cache.enforce(700 * MB);
    expect(evicted.map((x) => x.trackId)).toEqual(['b']);
  });

  it('promotes a cached track when a collection starts referencing it', async () => {
    const { cache, add, manifest } = await setup();
    await add('a', 900 * MB, 1);
    await manifest.setReference('playlist:p', ['a']);
    expect(await cache.enforce(100 * MB)).toEqual([]);
    expect(cache.usage()).toEqual({ pinnedBytes: 900 * MB, cachedBytes: 0 });
  });

  it('clearCache removes every unpinned, non playing artifact', async () => {
    const { cache, add, manifest, files } = await setup(['playing']);
    await add('pinned', 10, 1);
    await add('playing', 10, 1);
    await add('stale', 10, 1);
    await manifest.setReference('album:a', ['pinned']);
    const cleared = await cache.clear();
    expect(cleared.map((a) => a.trackId)).toEqual(['stale']);
    expect([...files.files.keys()].sort()).toEqual(['media/pinned.mp3', 'media/playing.mp3']);
  });
});
