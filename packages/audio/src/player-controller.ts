import {
  compact,
  type PlaybackState,
  type QueueEntry,
  type Repeat,
  type Track,
} from '@murimusic/core';
import {
  loadVersioned,
  saveVersioned,
  type LocalStore,
  type VersionedSpec,
} from '@murimusic/storage';
import { z } from 'zod';
import type { AudioEngine } from './audio-engine';

const trackSchema = z.object({
  id: z.string(),
  title: z.string(),
  artist: z.string(),
  album: z.string().optional(),
  albumId: z.string().optional(),
  artistId: z.string().optional(),
  coverArt: z.string().optional(),
  durationMs: z.number().optional(),
  bitrateKbps: z.number().optional(),
  contentType: z.string().optional(),
  trackNumber: z.number().optional(),
  discNumber: z.number().optional(),
  genre: z.string().optional(),
});
const persistedSchema = z.object({
  queue: z.array(z.object({ entryId: z.string(), track: trackSchema })),
  currentEntryId: z.string().nullable(),
  positionMs: z.number().min(0),
  shuffle: z.boolean(),
  repeat: z.enum(['off', 'track', 'queue']),
});
type Persisted = z.infer<typeof persistedSchema>;

const PERSIST_KEY = 'player-state';
const SPEC: VersionedSpec<Persisted> = {
  currentVersion: 1,
  schema: persistedSchema,
  migrations: {},
};
const DEFAULT_PERSIST_INTERVAL_MS = 5000;
const EMPTY_STATE: PlaybackState = {
  queue: [],
  currentEntryId: null,
  positionMs: 0,
  durationMs: null,
  status: 'idle',
  shuffle: false,
  repeat: 'off',
  revision: 0,
};

export interface PlayerControllerOptions {
  readonly engine: AudioEngine;
  readonly store: LocalStore;
  readonly now?: () => number;
  readonly persistIntervalMs?: number;
}

type Listener = (state: PlaybackState) => void;

/**
 * Mirrors the native engine into JavaScript. The engine stays the single authority: state is only
 * ever replaced by engine events (newer revision) or by an explicit snapshot after foreground.
 * Persists identifiers, metadata and position (never URLs) and restores them paused.
 */
export class PlayerController {
  private state: PlaybackState = EMPTY_STATE;
  private baselineRevision = -1;
  private commandChain: Promise<unknown> = Promise.resolve();
  private persistChain: Promise<unknown> = Promise.resolve();
  private lastSignature = '';
  private lastPersistAt = Number.NEGATIVE_INFINITY;
  private readonly listeners = new Set<Listener>();
  private unsubscribe: (() => void) | null = null;
  private readonly now: () => number;
  private readonly persistIntervalMs: number;

  constructor(private readonly options: PlayerControllerOptions) {
    this.now = options.now ?? Date.now;
    this.persistIntervalMs = options.persistIntervalMs ?? DEFAULT_PERSIST_INTERVAL_MS;
  }

  getState(): PlaybackState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Subscribes to the engine, then restores the persisted queue (paused, never autoplaying). */
  async start(): Promise<void> {
    this.unsubscribe ??= this.options.engine.subscribe((state) => {
      this.acceptEvent(state);
    });
    const loaded = await loadVersioned(this.options.store, PERSIST_KEY, SPEC);
    if (!loaded.ok || loaded.value === null || loaded.value.queue.length === 0) return;
    const saved = loaded.value;
    const entries: QueueEntry[] = saved.queue.map((e) => ({
      entryId: e.entryId,
      track: toTrack(e.track),
    }));
    const start = entries.find((e) => e.entryId === saved.currentEntryId) ?? entries[0];
    if (start === undefined) return;
    await this.enqueue(async () => {
      await this.options.engine.load(entries, start.entryId, saved.positionMs);
      if (saved.shuffle) await this.options.engine.setShuffle(true);
      if (saved.repeat !== 'off') await this.options.engine.setRepeat(saved.repeat);
    });
    await this.resync();
  }

  /** Accepts an engine event only when it is newer than what was already applied. */
  acceptEvent(state: PlaybackState): void {
    if (state.revision <= this.baselineRevision) return;
    this.apply(state);
  }

  /** Foreground snapshot: authoritative even if the engine restarted and its revision went down. */
  async resync(): Promise<void> {
    this.apply(await this.options.engine.getState());
  }

  onForeground(): Promise<void> {
    return this.resync();
  }

  async onBackground(): Promise<void> {
    await this.persist(this.state);
  }

  /** Resolves when queued commands and persistence writes have finished. */
  async settled(): Promise<void> {
    await this.commandChain.catch(() => undefined);
    await this.persistChain.catch(() => undefined);
  }

  load(entries: readonly QueueEntry[], startEntryId: string, positionMs = 0): Promise<void> {
    return this.enqueue(() => this.options.engine.load(entries, startEntryId, positionMs));
  }
  play(): Promise<void> {
    return this.enqueue(() => this.options.engine.play());
  }
  pause(): Promise<void> {
    return this.enqueue(() => this.options.engine.pause());
  }
  stop(): Promise<void> {
    return this.enqueue(() => this.options.engine.stop());
  }
  seek(positionMs: number): Promise<void> {
    return this.enqueue(() => this.options.engine.seek(positionMs));
  }
  next(): Promise<void> {
    return this.enqueue(() => this.options.engine.next());
  }
  previous(): Promise<void> {
    return this.enqueue(() => this.options.engine.previous());
  }
  setShuffle(enabled: boolean): Promise<void> {
    return this.enqueue(() => this.options.engine.setShuffle(enabled));
  }
  setRepeat(mode: Repeat): Promise<void> {
    return this.enqueue(() => this.options.engine.setRepeat(mode));
  }
  replaceQueue(entries: readonly QueueEntry[], currentEntryId: string): Promise<void> {
    return this.enqueue(() => this.options.engine.replaceQueue(entries, currentEntryId));
  }
  addToEnd(entries: readonly QueueEntry[]): Promise<void> {
    return this.enqueue(() => this.options.engine.addToEnd(entries));
  }
  playNext(entries: readonly QueueEntry[]): Promise<void> {
    return this.enqueue(() => this.options.engine.playNext(entries));
  }
  moveEntry(entryId: string, toIndex: number): Promise<void> {
    return this.enqueue(() => this.options.engine.moveEntry(entryId, toIndex));
  }
  removeEntry(entryId: string): Promise<void> {
    return this.enqueue(() => this.options.engine.removeEntry(entryId));
  }
  clear(): Promise<void> {
    return this.enqueue(() => this.options.engine.clear());
  }

  async dispose(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = null;
    await this.settled();
  }

  /** Commands reach the engine strictly in call order, even when earlier ones are slower. */
  private enqueue(command: () => Promise<void>): Promise<void> {
    const run = this.commandChain.catch(() => undefined).then(command);
    this.commandChain = run;
    return run;
  }

  private apply(next: PlaybackState): void {
    const previous = this.state;
    this.state = next;
    this.baselineRevision = next.revision;
    for (const listener of this.listeners) listener(next);
    this.persistIfNeeded(previous, next);
  }

  private persistIfNeeded(previous: PlaybackState, next: PlaybackState): void {
    const signature = JSON.stringify([
      next.queue.map((e) => e.entryId),
      next.currentEntryId,
      next.shuffle,
      next.repeat,
    ]);
    const wasActive = isActive(previous.status);
    const leftActive = wasActive && !isActive(next.status);
    const dueByTime =
      next.positionMs !== previous.positionMs &&
      this.now() - this.lastPersistAt >= this.persistIntervalMs;
    if (signature !== this.lastSignature || leftActive || dueByTime) {
      this.lastSignature = signature;
      void this.persist(next);
    }
  }

  private persist(state: PlaybackState): Promise<void> {
    this.lastPersistAt = this.now();
    const document: Persisted = {
      queue: state.queue.map((e) => ({ entryId: e.entryId, track: e.track })),
      currentEntryId: state.currentEntryId,
      positionMs: state.positionMs,
      shuffle: state.shuffle,
      repeat: state.repeat,
    };
    const write = this.persistChain
      .catch(() => undefined)
      .then(async () => {
        await saveVersioned(this.options.store, PERSIST_KEY, SPEC, document);
      });
    this.persistChain = write;
    return write;
  }
}

function isActive(status: PlaybackState['status']): boolean {
  return status === 'playing' || status === 'buffering' || status === 'loading';
}

function toTrack(dto: z.infer<typeof trackSchema>): Track {
  const { id, title, artist, ...optional } = dto;
  return { id, title, artist, ...compact(optional) };
}
