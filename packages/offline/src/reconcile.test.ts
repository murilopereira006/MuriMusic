import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { err, ok, type AppError, type Result } from '@murimusic/core';
import { SyncJournal } from './journal';
import { PlaylistDrafts, type PlaylistState } from './drafts';
import { SyncReconciler, type SyncRemote } from './reconcile';

const SCOPE = { serverId: 'https://s.test', accountId: 'u' };

class FakeRemote implements SyncRemote {
  readonly calls: string[] = [];
  favoriteResult: Result<void, AppError> = ok(undefined);
  scrobbleResult: Result<'sent' | 'uncertain', AppError> = ok('sent');
  playlists = new Map<string, PlaylistState>();
  replaceResult: Result<'applied' | 'not_applied' | 'uncertain' | 'conflict', AppError> =
    ok('applied');
  createResult: Result<'created' | 'uncertain', AppError> = ok('created');
  fetchError: AppError | null = null;

  setFavorite(target: string, id: string, starred: boolean) {
    this.calls.push(`fav:${target}:${id}:${String(starred)}`);
    return Promise.resolve(this.favoriteResult);
  }
  submitScrobble(trackId: string, at: number) {
    this.calls.push(`scrobble:${trackId}:${String(at)}`);
    return Promise.resolve(this.scrobbleResult);
  }
  fetchPlaylist(id: string): Promise<Result<PlaylistState, AppError>> {
    this.calls.push(`fetch:${id}`);
    if (this.fetchError !== null) return Promise.resolve(err(this.fetchError));
    const state = this.playlists.get(id);
    return Promise.resolve(state === undefined ? err({ kind: 'not_found' }) : ok(state));
  }
  replacePlaylist(id: string, change: { name?: string; trackIds: readonly string[] }) {
    this.calls.push(`replace:${id}:${change.trackIds.join(',')}:${change.name ?? '-'}`);
    return Promise.resolve(this.replaceResult);
  }
  createPlaylist(name: string, trackIds: readonly string[]) {
    this.calls.push(`create:${name}:${trackIds.join(',')}`);
    return Promise.resolve(this.createResult);
  }
}

async function setup() {
  const store = new AtomicJsonStore(new MemoryFileSystem(), 'o');
  const j = await SyncJournal.open({ store, scope: SCOPE, now: () => 1 });
  const d = await PlaylistDrafts.open({ store, scope: SCOPE });
  if (!j.ok || !d.ok) throw new Error('open');
  const remote = new FakeRemote();
  const applied: string[] = [];
  const reconciler = new SyncReconciler({
    journal: j.value,
    drafts: d.value,
    remote,
    onPlaylistApplied: (id) => {
      applied.push(id);
      return Promise.resolve();
    },
  });
  return { journal: j.value, drafts: d.value, remote, reconciler, applied };
}

const BASE: PlaylistState = { name: 'Rock', trackIds: ['a', 'b'] };

describe('SyncReconciler', () => {
  it('sends operations in the order they were recorded and clears them', async () => {
    const { journal, remote, reconciler } = await setup();
    await journal.recordScrobble('t1', 10);
    await journal.recordFavorite('track', 't2', true);
    await journal.recordScrobble('t3', 20);
    const report = await reconciler.run();
    expect(remote.calls).toEqual(['scrobble:t1:10', 'fav:track:t2:true', 'scrobble:t3:20']);
    expect(journal.all()).toEqual([]);
    expect(report).toMatchObject({ sent: 3, halted: null });
  });

  it('marks an uncertain scrobble instead of resending it', async () => {
    const { journal, remote, reconciler } = await setup();
    remote.scrobbleResult = ok('uncertain');
    await journal.recordScrobble('t1', 10);
    await reconciler.run();
    await reconciler.run();
    expect(remote.calls).toEqual(['scrobble:t1:10']);
    expect(journal.summary()).toEqual({ pending: 0, uncertain: 1, failed: 0 });
  });

  it('halts on an auth failure, keeps everything pending and reports reauthentication', async () => {
    const { journal, remote, reconciler } = await setup();
    remote.favoriteResult = err({ kind: 'auth', code: 40 });
    await journal.recordFavorite('track', 'a', true);
    await journal.recordScrobble('t1', 10);
    const report = await reconciler.run();
    expect(report.halted).toBe('reauth_required');
    expect(remote.calls).toEqual(['fav:track:a:true']);
    expect(journal.summary().pending).toBe(2);
  });

  it('halts without losing anything when the network is down', async () => {
    const { journal, remote, reconciler } = await setup();
    remote.scrobbleResult = err({ kind: 'network' });
    await journal.recordScrobble('t1', 10);
    await journal.recordScrobble('t2', 11);
    const report = await reconciler.run();
    expect(report.halted).toBe('unavailable');
    expect(remote.calls).toHaveLength(1);
    expect(journal.summary().pending).toBe(2);
  });

  it('records permanent failures per operation and continues with the rest', async () => {
    const { journal, remote, reconciler } = await setup();
    remote.favoriteResult = err({ kind: 'not_found' });
    await journal.recordFavorite('track', 'gone', true);
    await journal.recordScrobble('t1', 10);
    const report = await reconciler.run();
    expect(report).toMatchObject({ sent: 1, failed: 1, halted: null });
    expect(journal.all()[0]).toMatchObject({ state: 'failed', error: 'not_found' });
  });

  it('applies a clean playlist draft and notifies so downloads can follow', async () => {
    const { drafts, remote, reconciler, applied } = await setup();
    remote.playlists.set('pl', BASE);
    await drafts.editDraft('pl', BASE, { name: 'Rock', trackIds: ['a'] });
    const report = await reconciler.run();
    expect(remote.calls).toContain('replace:pl:a:-');
    expect(applied).toEqual(['pl']);
    expect(drafts.list()).toEqual([]);
    expect(report.draftsApplied).toBe(1);
  });

  it('sends a rename together with the track change', async () => {
    const { drafts, remote, reconciler } = await setup();
    remote.playlists.set('pl', BASE);
    await drafts.editDraft('pl', BASE, { name: 'Classic', trackIds: ['a', 'b'] });
    await reconciler.run();
    expect(remote.calls).toContain('replace:pl:a,b:Classic');
  });

  it('turns a diverged remote playlist into a visible conflict without writing anything', async () => {
    const { drafts, remote, reconciler } = await setup();
    remote.playlists.set('pl', { name: 'Rock', trackIds: ['z'] });
    await drafts.editDraft('pl', BASE, { name: 'Rock', trackIds: ['a'] });
    const report = await reconciler.run();
    expect(remote.calls.some((c) => c.startsWith('replace'))).toBe(false);
    expect(drafts.conflicts()).toHaveLength(1);
    expect(report.conflicts).toBe(1);
  });

  it('turns a race detected by the server into a conflict too', async () => {
    const { drafts, remote, reconciler } = await setup();
    remote.playlists.set('pl', BASE);
    remote.replaceResult = ok('conflict');
    await drafts.editDraft('pl', BASE, { name: 'Rock', trackIds: ['a'] });
    await reconciler.run();
    expect(drafts.conflicts()).toHaveLength(1);
  });

  it('creates offline playlists and marks uncertain results without retrying blindly', async () => {
    const { drafts, remote, reconciler } = await setup();
    const id = await drafts.createDraft('Trip', ['x']);
    remote.createResult = ok('uncertain');
    await reconciler.run();
    await reconciler.run();
    expect(remote.calls.filter((c) => c.startsWith('create'))).toHaveLength(1);
    expect(drafts.get(id)?.state).toBe('uncertain');
  });

  it('halts on auth failure while fetching a draft base, leaving the draft pending', async () => {
    const { drafts, remote, reconciler } = await setup();
    remote.fetchError = { kind: 'auth', code: 40 };
    await drafts.editDraft('pl', BASE, { name: 'Rock', trackIds: ['a'] });
    const report = await reconciler.run();
    expect(report.halted).toBe('reauth_required');
    expect(drafts.pendingCount()).toBe(1);
  });

  it('marks a draft failed when the playlist no longer exists', async () => {
    const { drafts, reconciler } = await setup();
    await drafts.editDraft('pl', BASE, { name: 'Rock', trackIds: ['a'] });
    await reconciler.run();
    expect(drafts.list()[0]).toMatchObject({ state: 'failed', error: 'not_found' });
  });

  it('runs once at a time: concurrent calls share the same pass', async () => {
    const { journal, remote, reconciler } = await setup();
    await journal.recordScrobble('t1', 10);
    const [a, b] = await Promise.all([reconciler.run(), reconciler.run()]);
    expect(a).toBe(b);
    expect(remote.calls).toHaveLength(1);
  });
});
