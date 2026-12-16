import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { PlaylistDrafts, hasDiverged, type PlaylistState } from './drafts';

const SCOPE = { serverId: 'https://s.test', accountId: 'u' };
const base: PlaylistState = { name: 'Rock', trackIds: ['a', 'b', 'c'], changed: '2026-01-01' };

async function open(fs = new MemoryFileSystem()) {
  let n = 0;
  const r = await PlaylistDrafts.open({
    store: new AtomicJsonStore(fs, 'o'),
    scope: SCOPE,
    newId: () => `d${String((n += 1))}`,
  });
  if (!r.ok) throw new Error('drafts');
  return { fs, drafts: r.value };
}

describe('hasDiverged', () => {
  it('is false when name and track sequence match, regardless of the changed stamp', () => {
    expect(hasDiverged(base, { ...base, changed: 'other' })).toBe(false);
  });
  it('is true when the sequence or the name differs', () => {
    expect(hasDiverged(base, { ...base, trackIds: ['a', 'c', 'b'] })).toBe(true);
    expect(hasDiverged(base, { ...base, trackIds: ['a', 'b'] })).toBe(true);
    expect(hasDiverged(base, { ...base, name: 'Pop' })).toBe(true);
  });
});

describe('PlaylistDrafts', () => {
  it('creates an offline playlist draft and exposes it to the UI immediately', async () => {
    const { drafts } = await open();
    const id = await drafts.createDraft('Road trip', ['x', 'y']);
    expect(drafts.get(id)).toMatchObject({
      kind: 'create',
      state: 'pending',
      name: 'Road trip',
      trackIds: ['x', 'y'],
    });
    expect(drafts.pendingCount()).toBe(1);
  });

  it('records the remote snapshot once and keeps updating the desired state', async () => {
    const { drafts } = await open();
    await drafts.editDraft('pl1', base, { name: 'Rock', trackIds: ['a', 'b'] });
    await drafts.editDraft(
      'pl1',
      { name: 'IGNORED', trackIds: [] },
      { name: 'Rock', trackIds: ['b'] },
    );
    const draft = drafts.forPlaylist('pl1');
    expect(draft).toMatchObject({ kind: 'edit', base, name: 'Rock', trackIds: ['b'] });
    expect(drafts.list()).toHaveLength(1);
  });

  it('drops the draft when the desired state returns to the base', async () => {
    const { drafts } = await open();
    await drafts.editDraft('pl1', base, { name: 'Rock', trackIds: ['a'] });
    await drafts.editDraft('pl1', base, { name: 'Rock', trackIds: ['a', 'b', 'c'] });
    expect(drafts.list()).toEqual([]);
  });

  it('persists drafts across restarts', async () => {
    const first = await open();
    await first.drafts.createDraft('Keep me', ['1']);
    const again = await open(first.fs);
    expect(again.drafts.list().map((d) => d.name)).toEqual(['Keep me']);
  });

  it('shows a conflict with the remote state and stops treating the draft as pending', async () => {
    const { drafts } = await open();
    await drafts.editDraft('pl1', base, { name: 'Rock', trackIds: ['a'] });
    const id = drafts.forPlaylist('pl1')?.id ?? '';
    await drafts.markConflict(id, { name: 'Rock', trackIds: ['z'] });
    expect(drafts.get(id)).toMatchObject({ state: 'conflict', remote: { trackIds: ['z'] } });
    expect(drafts.pendingCount()).toBe(0);
    expect(drafts.conflicts()).toHaveLength(1);
  });

  it('keep_mine rebases the draft on the remote state and queues it again', async () => {
    const { drafts } = await open();
    await drafts.editDraft('pl1', base, { name: 'Rock', trackIds: ['a'] });
    const id = drafts.forPlaylist('pl1')?.id ?? '';
    await drafts.markConflict(id, { name: 'Rock', trackIds: ['z'] });
    await drafts.resolve(id, 'keep_mine');
    expect(drafts.get(id)).toMatchObject({
      state: 'pending',
      base: { trackIds: ['z'] },
      trackIds: ['a'],
    });
  });

  it('keep_theirs discards the local draft', async () => {
    const { drafts } = await open();
    await drafts.editDraft('pl1', base, { name: 'Rock', trackIds: ['a'] });
    const id = drafts.forPlaylist('pl1')?.id ?? '';
    await drafts.markConflict(id, { name: 'Rock', trackIds: ['z'] });
    await drafts.resolve(id, 'keep_theirs');
    expect(drafts.list()).toEqual([]);
  });

  it('keep_both turns the local version into a new playlist so nothing is lost', async () => {
    const { drafts } = await open();
    await drafts.editDraft('pl1', base, { name: 'Rock', trackIds: ['a'] });
    const id = drafts.forPlaylist('pl1')?.id ?? '';
    await drafts.markConflict(id, { name: 'Rock', trackIds: ['z'] });
    await drafts.resolve(id, 'keep_both', 'Rock (offline)');
    expect(drafts.get(id)).toMatchObject({
      kind: 'create',
      state: 'pending',
      name: 'Rock (offline)',
      trackIds: ['a'],
    });
    expect(drafts.forPlaylist('pl1')).toBeNull();
  });

  it('marks uncertain and failed drafts, and allows retrying a failed one', async () => {
    const { drafts } = await open();
    const a = await drafts.createDraft('A', []);
    const b = await drafts.createDraft('B', []);
    await drafts.markUncertain(a);
    await drafts.markFailed(b, 'permission');
    expect(drafts.get(a)?.state).toBe('uncertain');
    expect(drafts.get(b)).toMatchObject({ state: 'failed', error: 'permission' });
    await drafts.retry(b);
    expect(drafts.get(b)?.state).toBe('pending');
  });

  it('removes a draft once it was synced', async () => {
    const { drafts } = await open();
    const id = await drafts.createDraft('A', ['1']);
    await drafts.markSynced(id);
    expect(drafts.list()).toEqual([]);
  });
});
