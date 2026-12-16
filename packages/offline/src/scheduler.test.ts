import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { err, ok, type AppError, type Result } from '@murimusic/core';
import {
  DownloadScheduler,
  type DownloadJob,
  type SchedulerDeps,
  type NetworkState,
} from './scheduler';
import type { TransferPort, TransferRequest, TransferOutcome } from './transfer';
import { MemoryMediaFiles } from './testing';

const SCOPE = { serverId: 'https://s.test', accountId: 'u' };
const OUTCOME: TransferOutcome = {
  status: 200,
  contentType: 'audio/mpeg',
  totalBytes: 3,
  resumed: false,
};

class ScriptedTransfer implements TransferPort {
  readonly calls: TransferRequest[] = [];
  active = 0;
  maxActive = 0;
  constructor(
    private readonly script: (
      call: number,
      request: TransferRequest,
    ) => Promise<Result<TransferOutcome, AppError>>,
  ) {}
  async download(request: TransferRequest): Promise<Result<TransferOutcome, AppError>> {
    this.calls.push(request);
    this.active += 1;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      return await this.script(this.calls.length, request);
    } finally {
      this.active -= 1;
    }
  }
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const success = (): Promise<Result<TransferOutcome, AppError>> => Promise.resolve(ok(OUTCOME));

function blockUntilAbort(request: TransferRequest): Promise<Result<TransferOutcome, AppError>> {
  return new Promise((resolve) => {
    const cancel = (): void => {
      resolve(err({ kind: 'cancelled' }));
    };
    if (request.signal?.aborted === true) cancel();
    request.signal?.addEventListener('abort', cancel);
  });
}

interface Harness {
  readonly scheduler: DownloadScheduler;
  readonly delays: number[];
  readonly finalized: DownloadJob[];
  readonly store: AtomicJsonStore;
  readonly fs: MemoryFileSystem;
  readonly files: MemoryMediaFiles;
}

async function harness(
  transfer: TransferPort,
  overrides: Partial<SchedulerDeps> = {},
  existing?: { store: AtomicJsonStore; fs: MemoryFileSystem; files: MemoryMediaFiles },
): Promise<Harness> {
  const fs = existing?.fs ?? new MemoryFileSystem();
  const store = existing?.store ?? new AtomicJsonStore(fs, 'data');
  const files = existing?.files ?? new MemoryMediaFiles();
  const delays: number[] = [];
  let counter = 0;
  const finalized: DownloadJob[] = [];
  const opened = await DownloadScheduler.open({
    store,
    scope: SCOPE,
    transfer,
    files,
    dir: 'media',
    planUrl: (job) => ok(`https://s.test/dl?id=${job.trackId}`),
    finalize: (job) => {
      finalized.push(job);
      return Promise.resolve(ok(undefined));
    },
    sleep: (ms) => {
      delays.push(ms);
      return Promise.resolve();
    },
    random: () => 0.5,
    newId: () => `s${String((counter += 1))}`,
    ...overrides,
  });
  if (!opened.ok) throw new Error('open failed');
  return { scheduler: opened.value, delays, finalized, store, fs, files };
}

const ONLINE_WIFI: NetworkState = { online: true, unmetered: true };

describe('DownloadScheduler', () => {
  it('downloads queued tracks with at most two workers and removes finished jobs', async () => {
    const transfer = new ScriptedTransfer(() => success());
    const h = await harness(transfer);
    await h.scheduler.enqueue(
      [1, 2, 3, 4, 5].map((n) => ({ trackId: `t${String(n)}`, quality: 'normal' as const })),
    );
    await h.scheduler.idle();
    expect(h.finalized).toHaveLength(5);
    expect(transfer.maxActive).toBeLessThanOrEqual(2);
    expect(h.scheduler.jobs()).toEqual([]);
  });

  it('deduplicates the same track and quality', async () => {
    const transfer = new ScriptedTransfer(() => success());
    const h = await harness(transfer);
    const item = { trackId: 't', quality: 'normal' } as const;
    await Promise.all([h.scheduler.enqueue([item, item]), h.scheduler.enqueue([item])]);
    await h.scheduler.idle();
    expect(transfer.calls).toHaveLength(1);
  });

  it('retries transient failures with exponential backoff and jitter, then succeeds', async () => {
    const transfer = new ScriptedTransfer((call) =>
      call < 3 ? Promise.resolve(err({ kind: 'network' })) : success(),
    );
    const h = await harness(transfer);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(h.finalized).toHaveLength(1);
    expect(h.delays).toEqual([750, 1500]);
  });

  it('honours Retry-After over the computed backoff', async () => {
    const transfer = new ScriptedTransfer((call) =>
      call === 1 ? Promise.resolve(err({ kind: 'rate_limited', retryAfterMs: 9000 })) : success(),
    );
    const h = await harness(transfer);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(h.delays).toEqual([9000]);
  });

  it('fails after three retries and keeps the job for the user to retry', async () => {
    const transfer = new ScriptedTransfer(() =>
      Promise.resolve(err({ kind: 'server', status: 503 })),
    );
    const h = await harness(transfer);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(transfer.calls).toHaveLength(4);
    expect(h.scheduler.jobs()[0]).toMatchObject({ state: 'failed', error: 'server' });
  });

  it.each([
    [{ kind: 'permission' }, 'permission'],
    [{ kind: 'not_found' }, 'not_found'],
    [{ kind: 'auth', code: 401 }, 'auth'],
    [{ kind: 'disk_full' }, 'disk_full'],
  ] as const)('does not retry %j', async (error, kind) => {
    const transfer = new ScriptedTransfer(() => Promise.resolve(err(error as AppError)));
    const h = await harness(transfer);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(transfer.calls).toHaveLength(1);
    expect(h.scheduler.jobs()[0]).toMatchObject({ state: 'failed', error: kind });
  });

  it('restarts without Range after the server rejects the range', async () => {
    const transfer = new ScriptedTransfer((call) =>
      call === 1
        ? Promise.resolve(err({ kind: 'protocol', detail: 'range_unsatisfiable' }))
        : success(),
    );
    const h = await harness(transfer);
    h.files.files.set('media/s1.part', Uint8Array.from([1, 2]));
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(transfer.calls[0]?.resumeFrom).toBe(2);
    expect(transfer.calls[1]?.resumeFrom ?? 0).toBe(0);
    expect(h.files.files.has('media/s1.part')).toBe(false);
    expect(h.finalized).toHaveLength(1);
  });

  it('pauses a running download, keeps the part file and resumes from its size', async () => {
    const transfer = new ScriptedTransfer((call, request) =>
      call === 1 ? blockUntilAbort(request) : success(),
    );
    const h = await harness(transfer);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await tick();
    const job = h.scheduler.jobs()[0];
    if (job === undefined) throw new Error('no job');
    h.files.files.set(`media/${job.fileStem}.part`, Uint8Array.from([1, 2]));
    await h.scheduler.pause(job.id);
    await h.scheduler.idle();
    expect(h.scheduler.jobs()[0]?.state).toBe('paused');
    await h.scheduler.resume(job.id);
    await h.scheduler.idle();
    expect(transfer.calls[1]?.resumeFrom).toBe(2);
    expect(h.finalized).toHaveLength(1);
  });

  it('is Wi-Fi only by default and waits for an unmetered connection', async () => {
    const transfer = new ScriptedTransfer(() => success());
    const h = await harness(transfer);
    h.scheduler.setNetwork({ online: true, unmetered: false });
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(transfer.calls).toHaveLength(0);
    expect(h.scheduler.jobs()[0]?.state).toBe('queued');
    h.scheduler.setNetwork(ONLINE_WIFI);
    await h.scheduler.idle();
    expect(h.finalized).toHaveLength(1);
  });

  it('downloads on mobile data once the user allows it', async () => {
    const transfer = new ScriptedTransfer(() => success());
    const h = await harness(transfer);
    h.scheduler.setNetwork({ online: true, unmetered: false });
    h.scheduler.setWifiOnly(false);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(h.finalized).toHaveLength(1);
  });

  it('interrupts running downloads when the network is lost without spending a retry', async () => {
    const transfer = new ScriptedTransfer((call, request) =>
      call === 1 ? blockUntilAbort(request) : success(),
    );
    const h = await harness(transfer);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await tick();
    h.scheduler.setNetwork({ online: false, unmetered: false });
    await h.scheduler.idle();
    expect(h.scheduler.jobs()[0]).toMatchObject({ state: 'queued', attempts: 0 });
    h.scheduler.setNetwork(ONLINE_WIFI);
    await h.scheduler.idle();
    expect(h.finalized).toHaveLength(1);
  });

  it('marks a job failed when finalization rejects the file', async () => {
    const transfer = new ScriptedTransfer(() => success());
    const h = await harness(transfer, {
      finalize: () => Promise.resolve(err({ kind: 'protocol', detail: 'invalid_media' })),
    });
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(h.scheduler.jobs()[0]).toMatchObject({ state: 'failed', error: 'protocol' });
  });

  it('retries a failed job on demand', async () => {
    let fail = true;
    const transfer = new ScriptedTransfer(() =>
      fail ? Promise.resolve(err({ kind: 'not_found' })) : success(),
    );
    const h = await harness(transfer);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    fail = false;
    const id = h.scheduler.jobs()[0]?.id ?? '';
    await h.scheduler.retry(id);
    await h.scheduler.idle();
    expect(h.scheduler.jobs()).toEqual([]);
  });

  it('survives a restart: unfinished jobs come back queued and finish', async () => {
    const first = await harness(new ScriptedTransfer((_c, r) => blockUntilAbort(r)));
    await first.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await tick();
    // simulated process death: the first scheduler is abandoned while "running"
    const second = await harness(new ScriptedTransfer(() => success()), {}, first);
    expect(second.scheduler.jobs()).toHaveLength(1);
    await second.scheduler.idle();
    expect(second.finalized).toHaveLength(1);
  });

  it('cancel removes the job and its part file', async () => {
    const transfer = new ScriptedTransfer((_c, r) => blockUntilAbort(r));
    const h = await harness(transfer);
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await tick();
    const job = h.scheduler.jobs()[0];
    if (job === undefined) throw new Error('no job');
    h.files.files.set(`media/${job.fileStem}.part`, Uint8Array.from([1]));
    await h.scheduler.cancel(job.id);
    await h.scheduler.idle();
    expect(h.scheduler.jobs()).toEqual([]);
    expect(h.files.files.size).toBe(0);
  });

  it('notifies listeners on changes', async () => {
    const h = await harness(new ScriptedTransfer(() => success()));
    let notifications = 0;
    h.scheduler.subscribe(() => (notifications += 1));
    await h.scheduler.enqueue([{ trackId: 't', quality: 'normal' }]);
    await h.scheduler.idle();
    expect(notifications).toBeGreaterThan(0);
  });
});
