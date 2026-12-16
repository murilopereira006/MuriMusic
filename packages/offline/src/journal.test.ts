import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { SyncJournal } from './journal';

const SCOPE = { serverId: 'https://s.test', accountId: 'u' };

async function open(fs = new MemoryFileSystem(), scope = SCOPE) {
  let n = 0;
  let clock = 1000;
  const r = await SyncJournal.open({
    store: new AtomicJsonStore(fs, 'o'),
    scope,
    newId: () => `op${String((n += 1))}`,
    now: () => (clock += 1),
  });
  if (!r.ok) throw new Error('journal');
  return { fs, journal: r.value };
}

describe('SyncJournal', () => {
  it('keeps only the last intent for the same favorite target (coalescing)', async () => {
    const { journal } = await open();
    await journal.recordFavorite('track', 't1', true);
    await journal.recordFavorite('track', 't1', false);
    await journal.recordFavorite('track', 't1', true);
    const ops = journal.pending();
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'favorite', targetId: 't1', starred: true });
  });

  it('does not coalesce across targets or target kinds', async () => {
    const { journal } = await open();
    await journal.recordFavorite('track', 'x', true);
    await journal.recordFavorite('album', 'x', true);
    await journal.recordFavorite('track', 'y', false);
    expect(journal.pending()).toHaveLength(3);
  });

  it('keeps every scrobble with its original listening time and ignores exact duplicates', async () => {
    const { journal } = await open();
    await journal.recordScrobble('t1', 5000);
    await journal.recordScrobble('t1', 9000);
    await journal.recordScrobble('t1', 5000);
    expect(journal.pending().map((o) => (o.kind === 'scrobble' ? o.listenedAtMs : null))).toEqual([
      5000, 9000,
    ]);
  });

  it('returns operations in the order they were recorded', async () => {
    const { journal } = await open();
    await journal.recordScrobble('a', 1);
    await journal.recordFavorite('track', 'b', true);
    await journal.recordScrobble('c', 2);
    expect(journal.pending().map((o) => o.kind)).toEqual(['scrobble', 'favorite', 'scrobble']);
  });

  it('a re-recorded favorite moves to the end of the queue', async () => {
    const { journal } = await open();
    await journal.recordFavorite('track', 'a', true);
    await journal.recordScrobble('c', 2);
    await journal.recordFavorite('track', 'a', false);
    expect(journal.pending().map((o) => o.kind)).toEqual(['scrobble', 'favorite']);
  });

  it('persists across restarts, isolated per account', async () => {
    const first = await open();
    await first.journal.recordFavorite('track', 't1', true);
    const again = await open(first.fs);
    expect(again.journal.pending()).toHaveLength(1);
    const other = await open(first.fs, { serverId: 'https://s.test', accountId: 'other' });
    expect(other.journal.pending()).toHaveLength(0);
  });

  it('settles operations: done removes, failed and uncertain are kept but not pending', async () => {
    const { journal } = await open();
    await journal.recordFavorite('track', 'a', true);
    await journal.recordScrobble('b', 1);
    await journal.recordScrobble('c', 2);
    const [fav, s1, s2] = journal.pending();
    if (fav === undefined || s1 === undefined || s2 === undefined) throw new Error('ops');
    await journal.settle(fav.id, { status: 'done' });
    await journal.settle(s1.id, { status: 'uncertain' });
    await journal.settle(s2.id, { status: 'failed', error: 'auth' });
    expect(journal.pending()).toEqual([]);
    expect(
      journal
        .all()
        .map((o) => o.state)
        .sort(),
    ).toEqual(['failed', 'uncertain']);
    expect(journal.summary()).toEqual({ pending: 0, uncertain: 1, failed: 1 });
  });

  it('a new favorite intent replaces a failed one for the same target', async () => {
    const { journal } = await open();
    await journal.recordFavorite('track', 'a', true);
    const first = journal.pending()[0];
    if (first === undefined) throw new Error('op');
    await journal.settle(first.id, { status: 'failed', error: 'permission' });
    await journal.recordFavorite('track', 'a', false);
    expect(journal.all()).toHaveLength(1);
    expect(journal.pending()).toHaveLength(1);
  });

  it('discards operations and can retry failed ones', async () => {
    const { journal } = await open();
    await journal.recordScrobble('a', 1);
    const op = journal.pending()[0];
    if (op === undefined) throw new Error('op');
    await journal.settle(op.id, { status: 'failed', error: 'server' });
    await journal.retry(op.id);
    expect(journal.pending()).toHaveLength(1);
    await journal.discard(op.id);
    expect(journal.all()).toEqual([]);
  });
});
