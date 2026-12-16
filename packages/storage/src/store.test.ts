import { describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { z } from 'zod';
import { AtomicJsonStore, loadVersioned, saveVersioned, scopeDirName } from './index';
import { MemoryFileSystem } from './testing';

const ROOT = 'store';

async function readBackup(fs: MemoryFileSystem, key: string): Promise<unknown> {
  const raw = await fs.readText(`${ROOT}/${key}.json.bak`);
  return raw === null ? null : (JSON.parse(raw) as unknown);
}

function setup() {
  const fs = new MemoryFileSystem();
  return { fs, store: new AtomicJsonStore(fs, ROOT) };
}

describe('AtomicJsonStore', () => {
  it('round trips JSON values', async () => {
    const { store } = setup();
    await store.writeAtomic('settings', { a: [1, 2], b: 'ç' });
    expect(await store.read('settings')).toEqual({ a: [1, 2], b: 'ç' });
  });

  it('returns null for unknown keys', async () => {
    const { store } = setup();
    expect(await store.read('missing')).toBeNull();
  });

  it('leaves no temporary file after a successful write', async () => {
    const { fs, store } = setup();
    await store.writeAtomic('k', 1);
    await store.writeAtomic('k', 2);
    expect(fs.paths().some((p) => p.endsWith('.tmp'))).toBe(false);
    expect(await store.read('k')).toBe(2);
  });

  it('keeps the previous value when the process dies before the commit rename', async () => {
    const { fs, store } = setup();
    await store.writeAtomic('k', 'old');
    fs.crashAfterMutations(2); // tmp written, bak cleaned, then crash before renames complete
    await expect(store.writeAtomic('k', 'new')).rejects.toThrow(/crash/);
    fs.recover();
    expect(await new AtomicJsonStore(fs, ROOT).read('k')).toBe('old');
  });

  it('recovers from the backup when the main file is missing mid-commit', async () => {
    const { fs, store } = setup();
    await store.writeAtomic('k', 'old');
    fs.crashAfterMutations(3); // main renamed to backup, new file never promoted
    await expect(store.writeAtomic('k', 'new')).rejects.toThrow(/crash/);
    fs.recover();
    expect(await new AtomicJsonStore(fs, ROOT).read('k')).toBe('old');
  });

  it('falls back to the backup when the main file is truncated', async () => {
    const { fs, store } = setup();
    await store.writeAtomic('k', { v: 1 });
    await store.writeAtomic('k', { v: 2 });
    fs.corrupt(`${ROOT}/k.json`, '{"v":');
    expect(await store.read('k')).toEqual({ v: 1 });
  });

  it('rejects keys that could escape the store directory', async () => {
    const { store } = setup();
    for (const key of ['../x', 'a/b', '', '..', '.hidden', 'a\\b', 'x'.repeat(200)]) {
      await expect(store.writeAtomic(key, 1)).rejects.toThrow(/invalid store key/i);
      await expect(store.read(key)).rejects.toThrow(/invalid store key/i);
    }
  });

  it('removes the value together with backup and temporary files', async () => {
    const { fs, store } = setup();
    await store.writeAtomic('k', 1);
    await store.writeAtomic('k', 2);
    await store.remove('k');
    expect(await store.read('k')).toBeNull();
    expect(fs.paths().filter((p) => p.startsWith(`${ROOT}/k.`))).toEqual([]);
  });
});

const schemaV3 = z.object({ name: z.string(), tags: z.array(z.string()) });
const spec = {
  currentVersion: 3,
  schema: schemaV3,
  migrations: {
    1: (old: unknown) => ({ ...(old as object), tags: [] }),
    2: (old: unknown) => ({
      ...(old as { label: string }),
      name: (old as { label: string }).label,
    }),
  },
} as const;

describe('versioned documents', () => {
  it('saves and loads the current version', async () => {
    const { store } = setup();
    expect((await saveVersioned(store, 'doc', spec, { name: 'a', tags: ['x'] })).ok).toBe(true);
    expect(await loadVersioned(store, 'doc', spec)).toEqual({
      ok: true,
      value: { name: 'a', tags: ['x'] },
    });
  });

  it('returns null value when nothing is stored', async () => {
    const { store } = setup();
    expect(await loadVersioned(store, 'doc', spec)).toEqual({ ok: true, value: null });
  });

  it('migrates older versions step by step and persists the result', async () => {
    const { fs, store } = setup();
    await store.writeAtomic('doc', { version: 1, data: { label: 'old' } });
    const res = await loadVersioned(store, 'doc', spec);
    expect(res).toEqual({ ok: true, value: { name: 'old', tags: [] } });
    expect(await store.read('doc')).toEqual({ version: 3, data: { name: 'old', tags: [] } });
    // The pre-migration document stays available as the rollback backup.
    expect(await readBackup(fs, 'doc')).toEqual({ version: 1, data: { label: 'old' } });
  });

  it('refuses documents written by a newer version and leaves them untouched', async () => {
    const { store } = setup();
    await store.writeAtomic('doc', { version: 9, data: { future: true } });
    const res = await loadVersioned(store, 'doc', spec);
    expect(res).toEqual(err({ kind: 'storage', detail: 'newer_version' }));
    expect(await store.read('doc')).toEqual({ version: 9, data: { future: true } });
  });

  it('fails with a typed error when data does not satisfy the schema', async () => {
    const { store } = setup();
    await store.writeAtomic('doc', { version: 3, data: { name: 1 } });
    expect(await loadVersioned(store, 'doc', spec)).toEqual(
      err({ kind: 'storage', detail: 'invalid_data' }),
    );
  });

  it('fails with a typed error for malformed envelopes', async () => {
    const { store } = setup();
    await store.writeAtomic('doc', 'not an envelope');
    expect(await loadVersioned(store, 'doc', spec)).toEqual(
      err({ kind: 'storage', detail: 'invalid_envelope' }),
    );
  });
});

describe('scopeDirName', () => {
  it('is deterministic, opaque and path safe', async () => {
    const scope = { serverId: 'https://music.example.test/../x', accountId: 'ana/../bob' };
    const a = await scopeDirName(scope);
    const b = await scopeDirName(scope);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(await scopeDirName({ ...scope, accountId: 'other' })).not.toBe(a);
  });
});
