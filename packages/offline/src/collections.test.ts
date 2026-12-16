import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import type { EnqueueItem } from './scheduler';
import { MediaManifest } from './manifest';
import { CollectionDownloads, collectionKey } from './collections';
import { MemoryMediaFiles } from './testing';

const SCOPE = { serverId: 'https://s.test', accountId: 'u' };

async function setup() {
  const files = new MemoryMediaFiles();
  const opened = await MediaManifest.open(new AtomicJsonStore(new MemoryFileSystem(), 'o'), SCOPE);
  if (!opened.ok) throw new Error('manifest');
  const manifest = opened.value;
  const queued: EnqueueItem[] = [];
  const downloads = new CollectionDownloads({
    manifest,
    files,
    dir: 'media',
    enqueue: (items) => {
      queued.push(...items);
      return Promise.resolve();
    },
    playingTrackIds: () => new Set(),
  });
  const addFile = async (trackId: string) => {
    files.files.set(`media/${trackId}.mp3`, Uint8Array.from([1]));
    await manifest.addArtifact({
      trackId,
      quality: 'normal',
      fileName: `${trackId}.mp3`,
      sizeBytes: 1,
      checksum: 'c',
    });
  };
  return { files, manifest, queued, downloads, addFile };
}

describe('CollectionDownloads', () => {
  it('builds collection keys that cannot collide between albums and playlists', () => {
    expect(collectionKey('album', '1')).not.toBe(collectionKey('playlist', '1'));
  });

  it('references the collection and enqueues only tracks not yet downloaded', async () => {
    const { downloads, queued, addFile, manifest } = await setup();
    await addFile('a');
    await downloads.download(collectionKey('album', 'al'), ['a', 'b', 'c'], 'normal');
    expect(queued).toEqual([
      { trackId: 'b', quality: 'normal' },
      { trackId: 'c', quality: 'normal' },
    ]);
    expect(manifest.referencesOf(collectionKey('album', 'al'))).toEqual(['a', 'b', 'c']);
  });

  it('reports progress as downloaded over total', async () => {
    const { downloads, addFile } = await setup();
    const key = collectionKey('playlist', 'p');
    await downloads.download(key, ['a', 'b'], 'normal');
    await addFile('a');
    expect(downloads.progress(key, 'normal')).toEqual({ downloaded: 1, total: 2 });
    expect(downloads.progress('playlist:none', 'normal')).toEqual({ downloaded: 0, total: 0 });
  });

  it('removing a collection deletes only files no other collection references', async () => {
    const { downloads, files, addFile } = await setup();
    await addFile('shared');
    await addFile('only');
    await downloads.download(collectionKey('album', 'x'), ['shared', 'only'], 'normal');
    await downloads.download(collectionKey('playlist', 'y'), ['shared'], 'normal');
    await downloads.remove(collectionKey('album', 'x'));
    expect(files.files.has('media/shared.mp3')).toBe(true);
    expect(files.files.has('media/only.mp3')).toBe(false);
  });

  it('syncing a changed playlist downloads new tracks and drops removed ones', async () => {
    const { downloads, files, queued, addFile } = await setup();
    const key = collectionKey('playlist', 'p');
    await addFile('a');
    await addFile('b');
    await downloads.download(key, ['a', 'b'], 'normal');
    queued.length = 0;
    await downloads.sync(key, ['b', 'c'], 'normal');
    expect(queued).toEqual([{ trackId: 'c', quality: 'normal' }]);
    expect(files.files.has('media/a.mp3')).toBe(false);
    expect(files.files.has('media/b.mp3')).toBe(true);
  });

  it('never deletes a track that is currently playing', async () => {
    const files = new MemoryMediaFiles();
    const opened = await MediaManifest.open(
      new AtomicJsonStore(new MemoryFileSystem(), 'o'),
      SCOPE,
    );
    if (!opened.ok) throw new Error('manifest');
    files.files.set('media/a.mp3', Uint8Array.from([1]));
    await opened.value.addArtifact({
      trackId: 'a',
      quality: 'normal',
      fileName: 'a.mp3',
      sizeBytes: 1,
      checksum: 'c',
    });
    const downloads = new CollectionDownloads({
      manifest: opened.value,
      files,
      dir: 'media',
      enqueue: () => Promise.resolve(),
      playingTrackIds: () => new Set(['a']),
    });
    await downloads.download('album:x', ['a'], 'normal');
    await downloads.remove('album:x');
    expect(files.files.has('media/a.mp3')).toBe(true);
  });
});
