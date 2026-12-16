import { ok, type Track } from '@murimusic/core';
import { EMPTY_DOWNLOADS_VIEW } from '@murimusic/ui';
import { describe, expect, it } from 'vitest';
import { AccountDownloads, type DownloadsFactory } from './account-downloads';
import type { DownloadsService } from './downloads-service';

const track: Track = { id: 'a', title: 'Alfa', artist: 'Ana' };

function fakeService(label: string) {
  const listeners = new Set<() => void>();
  const view = { ...EMPTY_DOWNLOADS_VIEW, quality: 'high' as const };
  const service = {
    label,
    getView: () => view,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    download: () => Promise.resolve(ok(undefined)),
    downloadedAlbums: () => [{ albumId: label, name: label, artist: 'x', trackCount: 1 }],
    searchTracks: () => [track],
  };
  return { service: service as unknown as DownloadsService, listeners };
}

describe('AccountDownloads', () => {
  it('is empty until an account is active, then delegates to the account service', async () => {
    const built = fakeService('one');
    const factory: DownloadsFactory = () => Promise.resolve(ok(built.service));
    const downloads = new AccountDownloads(factory);
    expect(downloads.getView()).toBe(EMPTY_DOWNLOADS_VIEW);
    expect(downloads.downloadedAlbums()).toEqual([]);

    await downloads.activate();
    expect(downloads.getView().quality).toBe('high');
    expect(downloads.downloadedAlbums()).toHaveLength(1);
    expect(downloads.searchTracks('alf')).toEqual([track]);
  });

  it('notifies on switch and forwards the inner notifications', async () => {
    const built = fakeService('one');
    const downloads = new AccountDownloads(() => Promise.resolve(ok(built.service)));
    let calls = 0;
    downloads.subscribe(() => {
      calls += 1;
    });
    await downloads.activate();
    expect(calls).toBe(1);
    [...built.listeners].forEach((l) => {
      l();
    });
    expect(calls).toBe(2);
  });

  it('drops the previous account service on deactivate', async () => {
    const built = fakeService('one');
    const downloads = new AccountDownloads(() => Promise.resolve(ok(built.service)));
    await downloads.activate();
    downloads.deactivate();
    expect(downloads.getView()).toBe(EMPTY_DOWNLOADS_VIEW);
    expect(built.listeners.size).toBe(0);
    expect(downloads.downloadedAlbums()).toEqual([]);
  });

  it('refuses downloads without an account', async () => {
    const downloads = new AccountDownloads(() => Promise.resolve(ok(fakeService('x').service)));
    const result = await downloads.download({ kind: 'album', id: 'a' }, [track]);
    expect(result).toEqual({ ok: false, error: { kind: 'auth', code: 40 } });
  });
});
