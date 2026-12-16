import {
  err,
  isRetryable,
  ok,
  type AccountScope,
  type AppError,
  type Quality,
  type Result,
} from '@murimusic/core';
import {
  loadVersioned,
  saveVersioned,
  scopeDirName,
  type LocalStore,
  type VersionedSpec,
} from '@murimusic/storage';
import { z } from 'zod';
import type { MediaFilesPort } from './media-files';
import type { TransferOutcome, TransferPort } from './transfer';

export type JobState = 'queued' | 'running' | 'paused' | 'failed';

export interface DownloadJob {
  readonly id: string;
  readonly trackId: string;
  readonly quality: Quality;
  /** Random local file stem. Server ids are never used to build paths. */
  readonly fileStem: string;
  readonly state: JobState;
  /** Failed transient attempts so far. */
  readonly attempts: number;
  /** Kind of the error that made the job fail. */
  readonly error?: AppError['kind'] | undefined;
}

export interface NetworkState {
  readonly online: boolean;
  /** Wi-Fi, ethernet or any non-metered connection. */
  readonly unmetered: boolean;
}

export interface SchedulerDeps {
  readonly store: LocalStore;
  readonly scope: AccountScope;
  readonly transfer: TransferPort;
  readonly files: MediaFilesPort;
  /** Directory (inside private storage) holding `.part` files. */
  readonly dir: string;
  /** Builds a fresh ephemeral URL for every attempt. */
  readonly planUrl: (job: DownloadJob) => Result<string, AppError>;
  /** Validates the `.part` file and promotes it. Owns the manifest update. */
  readonly finalize: (
    job: DownloadJob,
    partPath: string,
    outcome: TransferOutcome,
  ) => Promise<Result<void, AppError>>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly random: () => number;
  readonly newId?: () => string;
}

export interface EnqueueItem {
  readonly trackId: string;
  readonly quality: Quality;
}

const WORKERS = 2;
const MAX_RETRIES = 3;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_CAP_MS = 30_000;

const jobSchema = z.object({
  id: z.string(),
  trackId: z.string(),
  quality: z.enum(['economical', 'normal', 'high']),
  fileStem: z.string(),
  state: z.enum(['queued', 'running', 'paused', 'failed']),
  attempts: z.number().int().min(0),
  error: z
    .enum([
      'network',
      'timeout',
      'tls',
      'cancelled',
      'auth',
      'incompatible_auth',
      'permission',
      'not_found',
      'rate_limited',
      'server',
      'unsupported',
      'protocol',
      'invalid_input',
      'storage',
      'disk_full',
      'unknown',
    ])
    .optional(),
});
const documentSchema = z.object({ jobs: z.array(jobSchema) });
type Document = z.infer<typeof documentSchema>;
const SPEC: VersionedSpec<Document> = { currentVersion: 1, schema: documentSchema, migrations: {} };

const jobId = (trackId: string, quality: Quality): string => JSON.stringify([trackId, quality]);

type Interruption = 'pause' | 'network' | 'cancel';
interface Running {
  readonly controller: AbortController;
  interruption: Interruption | null;
}

/** Durable download queue: two workers, bounded retries, pause/resume, Wi-Fi only by default. */
export class DownloadScheduler {
  private readonly jobsById = new Map<string, DownloadJob>();
  private readonly running = new Map<string, Running>();
  private readonly inflight = new Set<Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private network: NetworkState = { online: true, unmetered: true };
  private wifiOnly = true;
  private writes: Promise<unknown> = Promise.resolve();
  private persistFailed = false;

  private constructor(
    private readonly deps: SchedulerDeps,
    private readonly storeKey: string,
  ) {}

  static async open(deps: SchedulerDeps): Promise<Result<DownloadScheduler, AppError>> {
    const storeKey = `downloads-${await scopeDirName(deps.scope)}`;
    const loaded = await loadVersioned(deps.store, storeKey, SPEC);
    if (!loaded.ok) return err(loaded.error);
    const scheduler = new DownloadScheduler(deps, storeKey);
    for (const job of loaded.value?.jobs ?? []) {
      // A job found "running" belongs to a process that died: it is simply queued again.
      scheduler.jobsById.set(job.id, {
        ...job,
        state: job.state === 'running' ? 'queued' : job.state,
      });
    }
    scheduler.schedule();
    return ok(scheduler);
  }

  jobs(): readonly DownloadJob[] {
    return [...this.jobsById.values()];
  }

  /** True when the last attempt to persist the queue failed (state is then memory only). */
  hasPersistenceFailure(): boolean {
    return this.persistFailed;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async enqueue(items: readonly EnqueueItem[]): Promise<void> {
    for (const item of items) {
      const id = jobId(item.trackId, item.quality);
      if (this.jobsById.has(id)) continue;
      this.jobsById.set(id, {
        id,
        trackId: item.trackId,
        quality: item.quality,
        fileStem: this.deps.newId?.() ?? crypto.randomUUID(),
        state: 'queued',
        attempts: 0,
      });
    }
    this.changed();
    this.schedule();
    await this.persist();
  }

  async pause(id: string): Promise<void> {
    const job = this.jobsById.get(id);
    if (job === undefined) return;
    const active = this.running.get(id);
    if (active !== undefined) {
      this.interrupt(active, 'pause');
      return;
    }
    if (job.state === 'queued') await this.update(id, { state: 'paused' });
  }

  async resume(id: string): Promise<void> {
    if (this.jobsById.get(id)?.state !== 'paused') return;
    await this.update(id, { state: 'queued' });
    this.schedule();
  }

  async retry(id: string): Promise<void> {
    const job = this.jobsById.get(id);
    if (job?.state !== 'failed') return;
    this.jobsById.set(id, { ...withoutError(job), state: 'queued', attempts: 0 });
    this.changed();
    this.schedule();
    await this.persist();
  }

  async cancel(id: string): Promise<void> {
    const job = this.jobsById.get(id);
    if (job === undefined) return;
    const active = this.running.get(id);
    if (active !== undefined) {
      this.interrupt(active, 'cancel');
      return;
    }
    await this.discard(job);
  }

  setNetwork(state: NetworkState): void {
    this.network = state;
    this.applyConnectivity();
  }

  setWifiOnly(value: boolean): void {
    this.wifiOnly = value;
    this.applyConnectivity();
  }

  /** Resolves when no download is in flight and nothing else can start. */
  async idle(): Promise<void> {
    while (this.inflight.size > 0) await Promise.allSettled([...this.inflight]);
    await this.writes;
  }

  private canTransfer(): boolean {
    return this.network.online && (!this.wifiOnly || this.network.unmetered);
  }

  private applyConnectivity(): void {
    if (this.canTransfer()) {
      this.schedule();
      return;
    }
    for (const active of this.running.values()) this.interrupt(active, 'network');
  }

  private interrupt(active: Running, reason: Interruption): void {
    active.interruption ??= reason;
    active.controller.abort();
  }

  private schedule(): void {
    if (!this.canTransfer()) return;
    for (const job of this.jobsById.values()) {
      if (this.running.size >= WORKERS) return;
      if (job.state !== 'queued' || this.running.has(job.id)) continue;
      const active: Running = { controller: new AbortController(), interruption: null };
      this.running.set(job.id, active);
      const task = this.run(job.id, active).finally(() => {
        this.running.delete(job.id);
        this.inflight.delete(task);
        this.schedule();
      });
      this.inflight.add(task);
    }
  }

  private partPath(job: DownloadJob): string {
    return `${this.deps.dir}/${job.fileStem}.part`;
  }

  private async run(id: string, active: Running): Promise<void> {
    await this.update(id, { state: 'running' });
    let rangeRetried = false;
    for (;;) {
      const job = this.jobsById.get(id);
      if (job === undefined) return;
      if (interruptionOf(active) !== null) return this.settleInterruption(job, active);

      const url = this.deps.planUrl(job);
      if (!url.ok) return this.fail(id, url.error);
      const part = this.partPath(job);
      const resumeFrom = (await this.deps.files.size(part)) ?? 0;
      if (interruptionOf(active) !== null) return this.settleInterruption(job, active);

      const result = await this.deps.transfer.download({
        url: url.value,
        destPath: part,
        resumeFrom,
        signal: active.controller.signal,
      });

      if (interruptionOf(active) !== null) return this.settleInterruption(job, active);
      if (result.ok) {
        const finalized = await this.deps.finalize(job, part, result.value);
        if (!finalized.ok) return this.fail(id, finalized.error);
        this.jobsById.delete(id);
        this.changed();
        return this.persist();
      }

      const error = result.error;
      if (error.kind === 'protocol' && error.detail.startsWith('range_') && !rangeRetried) {
        rangeRetried = true;
        await this.deps.files.remove(part);
        continue;
      }
      if (error.kind === 'network' && !this.network.online) {
        return this.update(id, { state: 'queued' });
      }
      if (!isRetryable(error)) return this.fail(id, error);

      const attempts = job.attempts + 1;
      if (attempts > MAX_RETRIES) return this.fail(id, error);
      await this.update(id, { attempts });
      await this.deps.sleep(this.delayFor(attempts, error));
    }
  }

  private delayFor(attempt: number, error: AppError): number {
    if (error.kind === 'rate_limited' && error.retryAfterMs !== undefined)
      return error.retryAfterMs;
    const exponential = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));
    return Math.round(exponential * (0.5 + this.deps.random() * 0.5));
  }

  private async settleInterruption(job: DownloadJob, active: Running): Promise<void> {
    const reason = interruptionOf(active);
    if (reason === null) return;
    if (reason === 'cancel') return this.discard(job);
    await this.update(job.id, { state: reason === 'pause' ? 'paused' : 'queued' });
  }

  private async discard(job: DownloadJob): Promise<void> {
    await this.deps.files.remove(this.partPath(job));
    this.jobsById.delete(job.id);
    this.changed();
    await this.persist();
  }

  private async fail(id: string, error: AppError): Promise<void> {
    await this.update(id, { state: 'failed', error: error.kind });
  }

  private async update(id: string, patch: Partial<DownloadJob>): Promise<void> {
    const job = this.jobsById.get(id);
    if (job === undefined) return;
    this.jobsById.set(id, { ...job, ...patch });
    this.changed();
    await this.persist();
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private persist(): Promise<void> {
    const snapshot: Document = { jobs: this.jobs().map((job) => ({ ...job })) };
    const write = this.writes.then(async () => {
      const saved = await saveVersioned(this.deps.store, this.storeKey, SPEC, snapshot);
      this.persistFailed = !saved.ok;
    });
    this.writes = write;
    return write;
  }
}

/** Read through a function so control-flow narrowing does not freeze a mutable field. */
function interruptionOf(active: Running): Interruption | null {
  return active.interruption;
}

function withoutError(job: DownloadJob): DownloadJob {
  return {
    id: job.id,
    trackId: job.trackId,
    quality: job.quality,
    fileStem: job.fileStem,
    state: job.state,
    attempts: job.attempts,
  };
}
