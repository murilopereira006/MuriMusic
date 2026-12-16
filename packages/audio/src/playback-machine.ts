import {
  err,
  ok,
  type AppError,
  type PlaybackState,
  type QueueEntry,
  type Repeat,
  type Result,
} from '@murimusic/core';
import { createRng, shuffled } from './rng';

/** Pressing "previous" after this much playback restarts the track instead of going back. */
export const RESTART_THRESHOLD_MS = 3000;

type Listener = (state: PlaybackState) => void;
type Status = PlaybackState['status'];

const invalid = (field: string): Result<never, AppError> => err({ kind: 'invalid_input', field });
const isActive = (status: Status): boolean =>
  status === 'playing' || status === 'buffering' || status === 'loading';

/**
 * Platform independent queue and playback state machine. Native engines own the real queue and
 * report back; this model defines (and tests) the semantics they must mirror: shuffle plays each
 * entry once per cycle, repeat modes, duplicate entries, removal of the current entry and a
 * monotonic revision for every state change.
 */
export class PlaybackMachine {
  private queue: QueueEntry[] = [];
  private order: string[] = [];
  private currentEntryId: string | null = null;
  private positionMs = 0;
  private durationMs: number | null = null;
  private status: Status = 'idle';
  private shuffle = false;
  private repeat: Repeat = 'off';
  private revision = 0;
  private readonly rng: () => number;
  private readonly listeners = new Set<Listener>();

  constructor(options: { readonly seed?: number } = {}) {
    this.rng = createRng(options.seed ?? Date.now());
  }

  getState(): PlaybackState {
    return {
      queue: [...this.queue],
      currentEntryId: this.currentEntryId,
      positionMs: this.positionMs,
      durationMs: this.durationMs,
      status: this.status,
      shuffle: this.shuffle,
      repeat: this.repeat,
      revision: this.revision,
    };
  }

  /** Entry ids in the order they will be played. */
  getOrder(): readonly string[] {
    return this.order;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ---- commands -----------------------------------------------------------------------------

  /** Loads a queue paused at `positionMs`. There is never an autoplay after a restore. */
  load(
    entries: readonly QueueEntry[],
    startEntryId: string,
    positionMs: number,
  ): Result<void, AppError> {
    if (hasDuplicateIds(entries)) return invalid('entries');
    if (!entries.some((e) => e.entryId === startEntryId)) return invalid('startEntryId');
    this.queue = [...entries];
    this.currentEntryId = startEntryId;
    this.rebuildOrder();
    this.durationMs = this.currentDuration();
    this.positionMs = this.clamp(positionMs);
    this.status = 'paused';
    this.commit();
    return ok(undefined);
  }

  play(): void {
    if (this.currentEntryId === null) return;
    if (this.status === 'ended') {
      this.goTo(this.order[0] ?? this.currentEntryId, 'playing');
      return;
    }
    if (isActive(this.status)) return;
    this.status = 'playing';
    this.commit();
  }

  pause(): void {
    if (!isActive(this.status)) return;
    this.status = 'paused';
    this.commit();
  }

  stop(): void {
    if (this.currentEntryId === null) return;
    this.positionMs = 0;
    this.status = 'paused';
    this.commit();
  }

  seek(positionMs: number): void {
    if (this.currentEntryId === null) return;
    const next = this.clamp(positionMs);
    if (next === this.positionMs) return;
    this.positionMs = next;
    this.commit();
  }

  next(): void {
    if (this.currentEntryId !== null) this.advance(true);
  }

  previous(): void {
    if (this.currentEntryId === null) return;
    if (this.positionMs > RESTART_THRESHOLD_MS) {
      this.seek(0);
      return;
    }
    const index = this.currentOrderIndex();
    const before = this.order[index - 1];
    if (before !== undefined) this.goTo(before, this.resumeStatus());
    else if (this.repeat === 'queue')
      this.goTo(this.order[this.order.length - 1] ?? this.currentEntryId, this.resumeStatus());
    else this.seek(0);
  }

  setShuffle(enabled: boolean): void {
    if (enabled === this.shuffle) return;
    this.shuffle = enabled;
    this.rebuildOrder();
    this.commit();
  }

  setRepeat(mode: Repeat): void {
    if (mode === this.repeat) return;
    this.repeat = mode;
    this.commit();
  }

  addToEnd(entries: readonly QueueEntry[]): Result<void, AppError> {
    if (this.collides(entries)) return invalid('entries');
    if (entries.length === 0) return ok(undefined);
    this.queue = [...this.queue, ...entries];
    for (const entry of entries) this.insertIntoOrder(entry.entryId, false);
    this.ensureCurrent();
    this.commit();
    return ok(undefined);
  }

  playNext(entries: readonly QueueEntry[]): Result<void, AppError> {
    if (this.collides(entries)) return invalid('entries');
    if (entries.length === 0) return ok(undefined);
    const queueIndex = this.queue.findIndex((e) => e.entryId === this.currentEntryId);
    this.queue.splice(queueIndex + 1, 0, ...entries);
    let orderIndex = this.currentOrderIndex();
    for (const entry of entries) {
      this.order.splice(orderIndex + 1, 0, entry.entryId);
      orderIndex += 1;
    }
    if (!this.shuffle) this.order = this.queue.map((e) => e.entryId);
    this.ensureCurrent();
    this.commit();
    return ok(undefined);
  }

  move(entryId: string, toIndex: number): Result<void, AppError> {
    const from = this.queue.findIndex((e) => e.entryId === entryId);
    const moving = this.queue[from];
    if (moving === undefined) return err({ kind: 'not_found' });
    this.queue.splice(from, 1);
    this.queue.splice(Math.max(0, Math.min(toIndex, this.queue.length)), 0, moving);
    if (!this.shuffle) this.order = this.queue.map((e) => e.entryId);
    this.commit();
    return ok(undefined);
  }

  remove(entryId: string): Result<void, AppError> {
    if (!this.queue.some((e) => e.entryId === entryId)) return err({ kind: 'not_found' });
    const wasCurrent = entryId === this.currentEntryId;
    const orderIndex = this.order.indexOf(entryId);
    const status = this.resumeStatus();
    this.queue = this.queue.filter((e) => e.entryId !== entryId);
    this.order = this.order.filter((id) => id !== entryId);
    if (this.queue.length === 0) {
      this.reset();
    } else if (wasCurrent) {
      const successor = this.order[orderIndex];
      if (successor !== undefined) {
        this.goTo(successor, status);
        return ok(undefined);
      }
      this.currentEntryId = this.order[this.order.length - 1] ?? null;
      this.durationMs = this.currentDuration();
      this.positionMs = this.durationMs ?? 0;
      this.status = 'ended';
    }
    this.commit();
    return ok(undefined);
  }

  clear(): void {
    if (this.queue.length === 0 && this.status === 'idle') return;
    this.queue = [];
    this.order = [];
    this.reset();
    this.commit();
  }

  replaceQueue(entries: readonly QueueEntry[], currentEntryId: string): Result<void, AppError> {
    if (hasDuplicateIds(entries)) return invalid('entries');
    if (!entries.some((e) => e.entryId === currentEntryId)) return invalid('currentEntryId');
    const sameCurrent = currentEntryId === this.currentEntryId;
    this.queue = [...entries];
    this.currentEntryId = currentEntryId;
    this.rebuildOrder();
    this.durationMs = this.currentDuration();
    if (!sameCurrent) this.positionMs = 0;
    if (this.status === 'idle' || this.status === 'ended') this.status = 'paused';
    this.commit();
    return ok(undefined);
  }

  // ---- feedback from the audio engine ---------------------------------------------------------

  /** The engine finished the current entry on its own (natural end). */
  trackEnded(): void {
    if (this.currentEntryId !== null) this.advance(false);
  }

  setBuffering(buffering: boolean): void {
    if (buffering && this.status === 'playing') this.status = 'buffering';
    else if (!buffering && this.status === 'buffering') this.status = 'playing';
    else return;
    this.commit();
  }

  reportPosition(positionMs: number): void {
    if (this.currentEntryId === null) return;
    const next = Math.max(0, Math.round(positionMs));
    if (next === this.positionMs) return;
    this.positionMs = next;
    this.commit();
  }

  reportDuration(durationMs: number): void {
    if (this.currentEntryId === null || this.durationMs === durationMs) return;
    this.durationMs = durationMs;
    this.commit();
  }

  reportError(): void {
    if (this.currentEntryId === null) return;
    this.status = 'error';
    this.commit();
  }

  // ---- internals ------------------------------------------------------------------------------

  private advance(manual: boolean): void {
    const current = this.currentEntryId;
    if (current === null) return;
    if (this.repeat === 'track' && !manual) {
      this.goTo(current, 'playing');
      return;
    }
    const following = this.order[this.currentOrderIndex() + 1];
    if (following !== undefined) {
      this.goTo(following, this.resumeStatus());
      return;
    }
    if (this.repeat === 'queue') {
      this.startNewCycle(current);
      return;
    }
    this.positionMs = this.durationMs ?? this.positionMs;
    this.status = 'ended';
    this.commit();
  }

  private startNewCycle(last: string): void {
    const all = this.queue.map((e) => e.entryId);
    let next = this.shuffle ? shuffled(all, this.rng) : all;
    if (this.shuffle && next.length > 1 && next[0] === last) next = [...next.slice(1), last];
    this.order = next;
    this.goTo(next[0] ?? last, this.resumeStatus());
  }

  private goTo(entryId: string, status: Status): void {
    this.currentEntryId = entryId;
    this.positionMs = 0;
    this.durationMs = this.currentDuration();
    this.status = status;
    this.commit();
  }

  /** Playback continues after a skip when it was running (or failed); a paused queue stays paused. */
  private resumeStatus(): Status {
    return isActive(this.status) || this.status === 'error' ? 'playing' : 'paused';
  }

  private currentOrderIndex(): number {
    return this.currentEntryId === null ? -1 : this.order.indexOf(this.currentEntryId);
  }

  private currentDuration(): number | null {
    const entry = this.queue.find((e) => e.entryId === this.currentEntryId);
    return entry?.track.durationMs ?? null;
  }

  private clamp(positionMs: number): number {
    const upper = this.durationMs ?? Number.POSITIVE_INFINITY;
    return Math.min(Math.max(0, Math.round(positionMs)), upper);
  }

  private rebuildOrder(): void {
    const all = this.queue.map((e) => e.entryId);
    if (!this.shuffle) {
      this.order = all;
      return;
    }
    const rest = all.filter((id) => id !== this.currentEntryId);
    this.order =
      this.currentEntryId === null
        ? shuffled(all, this.rng)
        : [this.currentEntryId, ...shuffled(rest, this.rng)];
  }

  private insertIntoOrder(entryId: string, afterCurrent: boolean): void {
    if (!this.shuffle) {
      this.order = this.queue.map((e) => e.entryId);
      return;
    }
    const start = this.currentOrderIndex() + 1;
    const slot = afterCurrent
      ? start
      : start + Math.floor(this.rng() * (this.order.length - start + 1));
    this.order.splice(slot, 0, entryId);
  }

  private ensureCurrent(): void {
    if (this.currentEntryId !== null) return;
    this.currentEntryId = this.order[0] ?? this.queue[0]?.entryId ?? null;
    this.durationMs = this.currentDuration();
    this.positionMs = 0;
    this.status = this.currentEntryId === null ? 'idle' : 'paused';
  }

  private collides(entries: readonly QueueEntry[]): boolean {
    const known = new Set(this.queue.map((e) => e.entryId));
    return hasDuplicateIds(entries) || entries.some((e) => known.has(e.entryId));
  }

  private reset(): void {
    this.currentEntryId = null;
    this.positionMs = 0;
    this.durationMs = null;
    this.status = 'idle';
  }

  private commit(): void {
    this.revision += 1;
    const snapshot = this.getState();
    for (const listener of this.listeners) listener(snapshot);
  }
}

function hasDuplicateIds(entries: readonly QueueEntry[]): boolean {
  return new Set(entries.map((e) => e.entryId)).size !== entries.length;
}
