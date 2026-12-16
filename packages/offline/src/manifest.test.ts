import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { MediaManifest } from './manifest';

const scopeA = { serverId: 'https://s.test', accountId: 'ana' };
const scopeB = { serverId: 'https://s.test', accountId: 'bob' };
const artifact = (trackId: string, quality: 'economical' | 'normal' | 'high' = 'normal') => ({
  trackId,
  quality,
  fileName: `${trackId}-${quality}.mp3`,
  sizeBytes: 1000,
  checksum: 'abc',
});

async function open(fs = new MemoryFileSystem(), scope = scopeA) {
  const m = await MediaManifest.open(new AtomicJsonStore(fs, 'offline'), scope);
  if (!m.ok) throw new Error('open failed');
  return { fs, manifest: m.value };
}

describe('MediaManifest', () => {
  it('starts empty and records artifacts keyed by track and quality', async () => {
    const { manifest } = await open();
    expect(manifest.find('t1', 'normal')).toBeNull();
    await manifest.addArtifact(artifact('t1'));
    await manifest.addArtifact(artifact('t1', 'high'));
    expect(manifest.find('t1', 'normal')?.fileName).toBe('t1-normal.mp3');
    expect(manifest.find('t1', 'high')).not.toBeNull();
    expect(manifest.list()).toHaveLength(2);
  });

  it('does not duplicate an artifact of the same quality', async () => {
    const { manifest } = await open();
    await manifest.addArtifact(artifact('t1'));
    await manifest.addArtifact(artifact('t1'));
    expect(manifest.list()).toHaveLength(1);
  });

  it('persists across restarts and survives a crash mid write', async () => {
    const { fs, manifest } = await open();
    await manifest.addArtifact(artifact('t1'));
    fs.crashAfterMutations(1);
    await expect(manifest.addArtifact(artifact('t2'))).rejects.toThrow();
    fs.recover();
    const again = await open(fs);
    expect(again.manifest.find('t1', 'normal')).not.toBeNull();
    expect(again.manifest.find('t2', 'normal')).toBeNull();
  });

  it('isolates accounts', async () => {
    const { fs, manifest } = await open();
    await manifest.addArtifact(artifact('t1'));
    const other = await open(fs, scopeB);
    expect(other.manifest.list()).toEqual([]);
  });

  it('tracks references and garbage collects only unreferenced artifacts', async () => {
    const { manifest } = await open();
    await manifest.addArtifact(artifact('t1'));
    await manifest.addArtifact(artifact('t2'));
    await manifest.setReference('album:1', ['t1', 't2']);
    await manifest.setReference('playlist:9', ['t2']);
    await manifest.removeReference('album:1');
    const removed = await manifest.collectGarbage({ playingTrackIds: new Set() });
    expect(removed.map((a) => a.trackId)).toEqual(['t1']);
    expect(manifest.find('t2', 'normal')).not.toBeNull();
  });

  it('never collects an artifact that is playing', async () => {
    const { manifest } = await open();
    await manifest.addArtifact(artifact('t1'));
    expect(await manifest.collectGarbage({ playingTrackIds: new Set(['t1']) })).toEqual([]);
  });

  it('keeps the old quality until the new one exists', async () => {
    const { manifest } = await open();
    await manifest.addArtifact(artifact('t1', 'normal'));
    await manifest.setReference('a', ['t1']);
    expect(manifest.find('t1', 'normal')).not.toBeNull();
    await manifest.addArtifact(artifact('t1', 'high'));
    expect(
      manifest
        .list()
        .map((a) => a.quality)
        .sort(),
    ).toEqual(['high', 'normal']);
  });

  it('handles 5000 artifacts', async () => {
    const { manifest } = await open();
    for (let i = 0; i < 5000; i += 1) manifest.addArtifactInMemory(artifact(`t${String(i)}`));
    await manifest.flush();
    expect(manifest.list()).toHaveLength(5000);
  });
});
