import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { LocalStorageFileSystem, type StorageLike } from './local-storage-fs';

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

describe('LocalStorageFileSystem', () => {
  it('reads, writes, lists and removes under a namespace', async () => {
    const storage = fakeStorage();
    const fs = new LocalStorageFileSystem(storage, 'app');
    expect(await fs.readText('a/b.json')).toBeNull();
    await fs.writeText('a/b.json', '{}');
    await fs.writeText('a/c.json', '[]');
    await fs.writeText('z/d.json', '1');
    expect(await fs.readText('a/b.json')).toBe('{}');
    expect((await fs.list('a/')).sort()).toEqual(['a/b.json', 'a/c.json']);
    await fs.remove('a/b.json');
    await fs.remove('a/missing.json');
    expect(await fs.readText('a/b.json')).toBeNull();
  });

  it('renames atomically and refuses to overwrite an existing destination', async () => {
    const fs = new LocalStorageFileSystem(fakeStorage(), 'app');
    await fs.writeText('x', '1');
    await fs.writeText('y', '2');
    await expect(fs.rename('x', 'y')).rejects.toThrow();
    await fs.rename('x', 'z');
    expect(await fs.readText('x')).toBeNull();
    expect(await fs.readText('z')).toBe('1');
    await expect(fs.rename('missing', 'q')).rejects.toThrow();
  });

  it('isolates namespaces from each other', async () => {
    const storage = fakeStorage();
    await new LocalStorageFileSystem(storage, 'one').writeText('k', 'v');
    expect(await new LocalStorageFileSystem(storage, 'two').readText('k')).toBeNull();
  });

  it('is enough for the atomic JSON store used by the app', async () => {
    const store = new AtomicJsonStore(new LocalStorageFileSystem(fakeStorage(), 'app'), 'data');
    await store.writeAtomic('session', { a: 1 });
    await store.writeAtomic('session', { a: 2 });
    expect(await store.read('session')).toEqual({ a: 2 });
  });
});
