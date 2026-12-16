import { err, ok, type Playlist, type PlaylistDetail } from '@murimusic/core';
import { describe, expect, it, vi } from 'vitest';
import type { ApiSet } from './api-provider';
import type { ApiSource } from './catalog-adapter';
import {
  createFavoritesPort,
  createPlaylistsPort,
  createSharePort,
  createSystemShare,
  type PlaylistOfflineQueue,
} from './library-adapters';

const playlist = (extra: Partial<Playlist> = {}): Playlist => ({
  id: 'p1',
  name: 'Treino',
  owner: 'ana',
  ...extra,
});
const detail = (ids: string[], extra: Partial<Playlist> = {}): PlaylistDetail => ({
  playlist: playlist(extra),
  tracks: ids.map((id) => ({ id, title: id, artist: 'A' })),
});

function source(parts: Record<string, unknown>): ApiSource {
  const apis = { username: 'ana', ...parts } as unknown as ApiSet;
  return {
    get: () => Promise.resolve(ok(apis)),
    peek: () => apis,
    onChange: () => () => undefined,
  };
}

describe('createPlaylistsPort', () => {
  it('marks only own, writable playlists as editable', async () => {
    const getPlaylist = vi
      .fn()
      .mockResolvedValueOnce(ok(detail(['a'])))
      .mockResolvedValueOnce(ok(detail(['a'], { owner: 'bia' })))
      .mockResolvedValueOnce(ok(detail(['a'], { readonly: true })));
    const port = createPlaylistsPort(source({ playlists: { getPlaylist } }));
    const flags = [];
    for (let i = 0; i < 3; i += 1) {
      const view = await port.get('p1');
      flags.push(view.ok && view.value.editable);
    }
    expect(flags).toEqual([true, false, false]);
  });

  it('prepares removal against the last known snapshot and reports conflicts as not applied', async () => {
    const getPlaylist = vi.fn().mockResolvedValue(ok(detail(['a', 'b'])));
    const editPlaylist = vi
      .fn()
      .mockResolvedValue(ok({ status: 'conflict', remote: detail(['a']) }));
    const port = createPlaylistsPort(source({ playlists: { getPlaylist, editPlaylist } }));
    await port.get('p1');
    const result = await port.removeAt('p1', 1);
    expect(editPlaylist).toHaveBeenCalledWith(
      'p1',
      { removeIndices: [1] },
      { base: { playlistId: 'p1', trackIds: ['a', 'b'] } },
    );
    expect(result).toEqual(ok({ status: 'not_applied' }));
  });

  it('never presents an uncertain result as success', async () => {
    const createPlaylist = vi.fn().mockResolvedValue(ok({ status: 'uncertain' }));
    const port = createPlaylistsPort(source({ playlists: { createPlaylist } }));
    expect(await port.create('X', [])).toEqual(ok({ status: 'uncertain' }));
  });

  it('returns the id of a created playlist', async () => {
    const createPlaylist = vi
      .fn()
      .mockResolvedValue(
        ok({ status: 'created', playlist: playlist({ id: 'new' }), privateConfirmed: true }),
      );
    const port = createPlaylistsPort(source({ playlists: { createPlaylist } }));
    expect(await port.create('X', ['a'])).toEqual(ok({ status: 'applied', playlistId: 'new' }));
    expect(createPlaylist).toHaveBeenCalledWith({ name: 'X', songIds: ['a'] });
  });

  it('queues writes locally while offline and surfaces conflicts from the queue', async () => {
    const resolve = vi.fn(() => Promise.resolve(ok(undefined)));
    const queueEdit = vi.fn(() => Promise.resolve());
    const queue: PlaylistOfflineQueue = {
      isOffline: () => true,
      createDraft: () => Promise.resolve(),
      hasConflict: (id) => id === 'p1',
      resolve,
      queueEdit,
    };
    const getPlaylist = vi.fn().mockResolvedValue(ok(detail(['a'])));
    const port = createPlaylistsPort(source({ playlists: { getPlaylist } }), queue);
    const view = await port.get('p1');
    expect(view.ok && view.value.conflict).toBe(true);
    expect(await port.removeAt('p1', 0)).toEqual(ok({ status: 'queued' }));
    expect(queueEdit).toHaveBeenCalledWith(
      'p1',
      { removeIndex: 0 },
      { name: 'Treino', trackIds: ['a'] },
    );
    expect(await port.create('N', [])).toEqual(ok({ status: 'queued' }));
    expect(await port.resolveConflict('p1', 'keep_both')).toEqual(ok({ status: 'applied' }));
    expect(resolve).toHaveBeenCalledWith('p1', 'keep_both');
  });

  it('refuses to delete while offline', async () => {
    const queue = { isOffline: () => true } as unknown as PlaylistOfflineQueue;
    const port = createPlaylistsPort(source({ playlists: {} }), queue);
    expect(await port.delete('p1')).toEqual(err({ kind: 'network' }));
  });
});

describe('createFavoritesPort', () => {
  it('stars and unstars the right kind of target', async () => {
    const star = vi.fn().mockResolvedValue(ok(undefined));
    const unstar = vi.fn().mockResolvedValue(ok(undefined));
    const port = createFavoritesPort(source({ starred: { star, unstar } }));
    await port.set('album', 'al1', true, 'Disco');
    await port.set('artist', 'ar1', false, 'Ana');
    expect(star).toHaveBeenCalledWith({ albumIds: ['al1'] });
    expect(unstar).toHaveBeenCalledWith({ artistIds: ['ar1'] });
  });

  it('records in the offline queue instead of calling the server', async () => {
    const record = vi.fn(() => Promise.resolve());
    const star = vi.fn();
    const port = createFavoritesPort(source({ starred: { star } }), {
      isOffline: () => true,
      record,
    });
    expect(await port.set('track', 't1', true, 'Alfa')).toEqual(ok('queued'));
    expect(record).toHaveBeenCalledWith('track', 't1', true, 'Alfa');
    expect(star).not.toHaveBeenCalled();
  });

  it('propagates server errors', async () => {
    const star = vi.fn().mockResolvedValue(err({ kind: 'server', status: 500 }));
    const port = createFavoritesPort(source({ starred: { star } }));
    expect(await port.set('track', 't1', true, 'Alfa')).toEqual(
      err({ kind: 'server', status: 500 }),
    );
  });
});

describe('createSharePort', () => {
  it('creates a share with description and expiry and returns only link and expiry', async () => {
    const createShare = vi
      .fn()
      .mockResolvedValue(ok({ id: 's', url: 'https://x.test/share/1', expiresAtMs: 5 }));
    const port = createSharePort(source({ shares: { createShare } }));
    const result = await port.create({ ids: ['a'], description: 'Disco', expiresAtMs: 5 });
    expect(createShare).toHaveBeenCalledWith({ ids: ['a'], description: 'Disco', expiresAtMs: 5 });
    expect(result).toEqual(ok({ url: 'https://x.test/share/1', expiresAtMs: 5 }));
  });

  it('propagates a permission error', async () => {
    const createShare = vi.fn().mockResolvedValue(err({ kind: 'permission' }));
    const port = createSharePort(source({ shares: { createShare } }));
    expect(await port.create({ ids: ['a'], expiresAtMs: 5 })).toEqual(err({ kind: 'permission' }));
  });
});

describe('createSystemShare', () => {
  it('copies through the clipboard and reports refusal', async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('denied'));
    const system = createSystemShare({ clipboard: { writeText } as unknown as Clipboard });
    expect(await system.copy('x')).toBe(true);
    expect(await system.copy('y')).toBe(false);
    expect(system.canShare).toBe(false);
  });

  it('uses the native sheet when present and ignores a dismissed sheet', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    const system = createSystemShare({ clipboard: {} as Clipboard, share });
    expect(system.canShare).toBe(true);
    await expect(system.share('https://x.test', 'T')).resolves.toBeUndefined();
    expect(share).toHaveBeenCalledWith({ url: 'https://x.test', title: 'T' });
  });
});
