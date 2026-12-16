import { err, ok, type Album, type AppError, type Result } from '@murimusic/core';
import { FetchTransport, SubsonicClient, type HomeApi } from '@murimusic/opensubsonic';
import { describe, expect, it, vi } from 'vitest';
import type { ApiSet } from './api-provider';
import { createCatalogPort, type ApiSource } from './catalog-adapter';

const client = new SubsonicClient({
  baseUrl: 'https://music.example.test/navidrome',
  auth: { kind: 'password', username: 'ana', password: 'pw' },
  transport: new FetchTransport(),
});

function source(apis: Result<ApiSet, AppError>, peek: ApiSet | null = null) {
  const listeners = new Set<() => void>();
  const value: ApiSource = {
    get: () => Promise.resolve(apis),
    peek: () => peek,
    onChange: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return {
    value,
    fire: () => {
      listeners.forEach((l) => {
        l();
      });
    },
  };
}

function apiSet(home: Partial<Pick<HomeApi, 'loadHome' | 'getAlbumList'>>): ApiSet {
  return { client, capabilities: {} as ApiSet['capabilities'], home: home as HomeApi };
}

describe('createCatalogPort', () => {
  it('delegates the home sections to the API', async () => {
    const sections = {
      recent: ok([] as Album[]),
      frequent: ok([] as Album[]),
      newest: ok([] as Album[]),
      starred: ok([] as Album[]),
      discover: ok([] as Album[]),
    };
    const loadHome = vi.fn(() => Promise.resolve(sections));
    const port = createCatalogPort(source(ok(apiSet({ loadHome }))).value);
    expect(await port.loadHome()).toBe(sections);
  });

  it('fails every section with the same error when there is no usable session', async () => {
    const port = createCatalogPort(source(err({ kind: 'auth', code: 40 })).value);
    const home = await port.loadHome();
    for (const section of Object.values(home))
      expect(section).toEqual(err({ kind: 'auth', code: 40 }));
  });

  it('requests album lists by type and offset', async () => {
    const getAlbumList = vi.fn(() =>
      Promise.resolve(ok({ items: [] as Album[], nextOffset: null })),
    );
    const port = createCatalogPort(source(ok(apiSet({ getAlbumList }))).value);
    await port.albumList('newest', 80);
    expect(getAlbumList).toHaveBeenCalledWith('newest', { offset: 80, size: 40 }, undefined);
  });

  it('builds a stable artwork URL per id and size, and refreshes it after an account change', () => {
    const s = source(ok(apiSet({})), apiSet({}));
    const port = createCatalogPort(s.value);
    const first = port.coverUrl('c1', 300);
    expect(first).toContain('/rest/getCoverArt.view');
    expect(port.coverUrl('c1', 300)).toBe(first);
    expect(port.coverUrl('c1', 600)).not.toBe(first);
    s.fire();
    expect(port.coverUrl('c1', 300)).not.toBe(first);
  });

  it('has no artwork URL without artwork or without a built client', () => {
    expect(
      createCatalogPort(source(ok(apiSet({})), apiSet({})).value).coverUrl(undefined, 300),
    ).toBeUndefined();
    expect(
      createCatalogPort(source(ok(apiSet({})), null).value).coverUrl('c1', 300),
    ).toBeUndefined();
  });
});
