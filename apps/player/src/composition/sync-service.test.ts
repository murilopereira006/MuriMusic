import { err, ok } from '@murimusic/core';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { describe, expect, it, vi } from 'vitest';
import { SyncService, type SyncServiceDeps } from './sync-service';

const SCOPE = { serverId: 'https://music.example.test', accountId: 'ana' };

function fixture(overrides: Partial<SyncServiceDeps['apis']> = {}, offline = true) {
  const star = vi.fn(() => Promise.resolve(ok(undefined)));
  const unstar = vi.fn(() => Promise.resolve(ok(undefined)));
  const submit = vi.fn(() => Promise.resolve(ok({ status: 'sent' as const })));
  const detail = {
    playlist: { id: 'p1', name: 'Treino', owner: 'ana' },
    tracks: [{ id: 'a', title: 'a', artist: 'x' }],
  };
  const getPlaylist = vi.fn(() => Promise.resolve(ok(detail)));
  const createPlaylist = vi.fn(() =>
    Promise.resolve(
      ok({ status: 'created' as const, playlist: detail.playlist, privateConfirmed: true }),
    ),
  );
  const editPlaylist = vi.fn(() =>
    Promise.resolve(ok({ status: 'applied' as const, trackIds: ['a'] })),
  );
  const replaceTracks = vi.fn(() =>
    Promise.resolve(ok({ status: 'applied' as const, trackIds: [] })),
  );
  const state = { offline };
  const apis = {
    starred: { star, unstar },
    scrobble: { submit },
    playlists: { getPlaylist, createPlaylist, editPlaylist, replaceTracks },
    ...overrides,
  };
  return {
    state,
    mocks: { star, unstar, submit, createPlaylist, editPlaylist, replaceTracks },
    create: () =>
      SyncService.create({
        store: new AtomicJsonStore(new MemoryFileSystem(), 'o'),
        scope: SCOPE,
        apis,
        isOffline: () => state.offline,
      }),
  };
}

async function service(f: ReturnType<typeof fixture>): Promise<SyncService> {
  const created = await f.create();
  if (!created.ok) throw new Error('create failed');
  return created.value;
}

describe('SyncService', () => {
  it('queues favorites with their label and exposes them in the view', async () => {
    const f = fixture();
    const sync = await service(f);
    await sync.record('track', 't1', true, 'Alfa');
    expect(sync.getView().ops).toEqual([
      expect.objectContaining({
        kind: 'favorite',
        state: 'pending',
        target: 'Alfa',
        starred: true,
      }),
    ]);
    expect(f.mocks.star).not.toHaveBeenCalled();
  });

  it('keeps only the final intent for the same favorite', async () => {
    const sync = await service(fixture());
    await sync.record('track', 't1', true, 'Alfa');
    await sync.record('track', 't1', false, 'Alfa');
    expect(sync.getView().ops).toHaveLength(1);
    expect(sync.getView().ops[0]?.starred).toBe(false);
  });

  it('sends the queue on syncNow and empties the view', async () => {
    const f = fixture();
    const sync = await service(f);
    await sync.record('track', 't1', true, 'Alfa');
    f.state.offline = false;
    await sync.syncNow();
    expect(f.mocks.star).toHaveBeenCalledWith({ trackIds: ['t1'] });
    expect(sync.getView().ops).toEqual([]);
    expect(sync.getView().running).toBe(false);
  });

  it('reports why a pass stopped and keeps operations pending', async () => {
    const star = vi.fn(() => Promise.resolve(err({ kind: 'network' as const })));
    const f = fixture({ starred: { star, unstar: star } });
    const sync = await service(f);
    await sync.record('track', 't1', true, 'Alfa');
    await sync.syncNow();
    expect(sync.getView().halted).toBe('unavailable');
    expect(sync.getView().ops[0]?.state).toBe('pending');
  });

  it('marks permanent failures as failed with a translatable error kind', async () => {
    const star = vi.fn(() => Promise.resolve(err({ kind: 'not_found' as const })));
    const f = fixture({ starred: { star, unstar: star } });
    const sync = await service(f);
    await sync.record('album', 'a1', true, 'Disco');
    await sync.syncNow();
    expect(sync.getView().ops[0]).toMatchObject({ state: 'failed', error: 'not_found' });
    await sync.retry(sync.getView().ops[0]?.id ?? '');
    expect(sync.getView().ops[0]?.state).toBe('pending');
  });

  it('discards an operation', async () => {
    const sync = await service(fixture());
    await sync.record('track', 't1', true, 'Alfa');
    await sync.discard(sync.getView().ops[0]?.id ?? '');
    expect(sync.getView().ops).toEqual([]);
  });

  it('turns offline playlist edits into one draft against the first snapshot', async () => {
    const f = fixture();
    const sync = await service(f);
    const base = { name: 'Treino', trackIds: ['a', 'b', 'c'] };
    await sync.queueEdit('p1', { removeIndex: 1 }, base);
    await sync.queueEdit('p1', { rename: 'Corrida' }, base);
    await sync.queueEdit('p1', { addTrackIds: ['z'] }, base);
    const ops = sync.getView().ops;
    expect(ops).toEqual([
      expect.objectContaining({ kind: 'playlist', state: 'pending', target: 'Corrida' }),
    ]);
  });

  it('creates drafts for new playlists and sends them later', async () => {
    const f = fixture();
    const sync = await service(f);
    await sync.createDraft('Viagem', ['a']);
    expect(sync.getView().ops[0]).toMatchObject({ kind: 'playlist', target: 'Viagem' });
    f.state.offline = false;
    await sync.syncNow();
    expect(f.mocks.createPlaylist).toHaveBeenCalledWith({ name: 'Viagem', songIds: ['a'] });
    expect(sync.getView().ops).toEqual([]);
  });

  it('surfaces a playlist conflict and resolves it', async () => {
    const f = fixture();
    const sync = await service(f);
    await sync.queueEdit('p1', { removeIndex: 0 }, { name: 'Treino', trackIds: ['x', 'y'] });
    f.state.offline = false;
    await sync.syncNow();
    expect(sync.hasConflict('p1')).toBe(true);
    expect(sync.getView().ops[0]?.state).toBe('conflict');
    const resolved = await sync.resolve('p1', 'keep_theirs');
    expect(resolved.ok).toBe(true);
    expect(sync.hasConflict('p1')).toBe(false);
    expect(sync.getView().ops).toEqual([]);
  });

  it('survives a restart: operations are persisted per account', async () => {
    const fs = new MemoryFileSystem();
    const mk = async () => {
      const f = fixture();
      const created = await SyncService.create({
        store: new AtomicJsonStore(fs, 'o'),
        scope: SCOPE,
        apis: {
          starred: { star: vi.fn(), unstar: vi.fn() },
          scrobble: { submit: vi.fn() },
          playlists: {},
        } as unknown as SyncServiceDeps['apis'],
        isOffline: () => f.state.offline,
      });
      if (!created.ok) throw new Error('x');
      return created.value;
    };
    const first = await mk();
    await first.record('track', 't1', true, 'Alfa');
    const second = await mk();
    expect(second.getView().ops).toHaveLength(1);
  });
});
