import { ok } from '@murimusic/core';
import { EMPTY_SYNC_VIEW } from '@murimusic/ui';
import { describe, expect, it, vi } from 'vitest';
import { AccountSync } from './account-sync';
import type { SyncService } from './sync-service';

function inner() {
  const listeners = new Set<() => void>();
  const record = vi.fn(() => Promise.resolve());
  const syncNow = vi.fn(() => Promise.resolve());
  const service = {
    getView: () => ({ ...EMPTY_SYNC_VIEW, running: true }),
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    record,
    syncNow,
    hasConflict: () => true,
  } as unknown as SyncService;
  return { service, listeners, record, syncNow };
}

describe('AccountSync', () => {
  it('is inert without an account', async () => {
    const sync = new AccountSync(
      () => Promise.resolve(ok(inner().service)),
      () => true,
    );
    expect(sync.getView()).toBe(EMPTY_SYNC_VIEW);
    expect(sync.hasConflict('p')).toBe(false);
    await sync.record('track', 't', true, 'x');
    expect(sync.isOffline()).toBe(true);
    expect(await sync.resolve('p', 'keep_mine')).toEqual({
      ok: false,
      error: { kind: 'auth', code: 40 },
    });
  });

  it('delegates to the account service and forwards notifications', async () => {
    const i = inner();
    const sync = new AccountSync(
      () => Promise.resolve(ok(i.service)),
      () => false,
    );
    let calls = 0;
    sync.subscribe(() => {
      calls += 1;
    });
    await sync.activate();
    expect(sync.getView().running).toBe(true);
    await sync.record('album', 'a', true, 'Disco');
    await sync.syncNow();
    expect(i.record).toHaveBeenCalledWith('album', 'a', true, 'Disco');
    expect(i.syncNow).toHaveBeenCalled();
    [...i.listeners].forEach((l) => {
      l();
    });
    expect(calls).toBe(2);
    expect(sync.hasConflict('p')).toBe(true);
  });

  it('stops listening to the previous account service', async () => {
    const i = inner();
    const sync = new AccountSync(
      () => Promise.resolve(ok(i.service)),
      () => false,
    );
    await sync.activate();
    sync.deactivate();
    expect(i.listeners.size).toBe(0);
    expect(sync.getView()).toBe(EMPTY_SYNC_VIEW);
  });
});
