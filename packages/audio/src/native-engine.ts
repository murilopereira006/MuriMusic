import type { PlaybackState, QueueEntry, Repeat } from '@murimusic/core';
import type { AudioEngine } from './audio-engine';

/** The only things the adapter needs from a native runtime (Tauri today; same shape for other bridges). */
export interface NativeBridge {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  /** Subscribes to state pushed by the native engine. Resolves to an unsubscribe function. */
  listen(handler: (state: PlaybackState) => void): Promise<() => void>;
}

/** Where each queue entry can be played from: `entryId -> file path or authenticated URL`. */
export type SourceMap = Readonly<Record<string, string>>;
export type ResolveSources = (entries: readonly QueueEntry[]) => Promise<SourceMap>;

type Listener = (state: PlaybackState) => void;

/**
 * `AudioEngine` implemented by a native engine behind a command bridge. The native side owns the
 * queue and the clock; this adapter resolves media sources (JS knows downloads and credentials,
 * native does not), forwards commands, and mirrors the pushed state using the revision counter so a
 * late event can never overwrite a newer one.
 */
export class NativeAudioEngine implements AudioEngine {
  private readonly listeners = new Set<Listener>();
  private lastRevision = -1;
  private stopListening: (() => void) | null = null;

  constructor(
    private readonly bridge: NativeBridge,
    private readonly resolveSources: ResolveSources,
  ) {}

  /** Starts mirroring native state. Call once before use. */
  async start(): Promise<void> {
    if (this.stopListening !== null) return;
    this.stopListening = await this.bridge.listen((state) => {
      if (state.revision <= this.lastRevision) return;
      this.lastRevision = state.revision;
      for (const listener of this.listeners) listener(state);
    });
  }

  async load(
    entries: readonly QueueEntry[],
    startEntryId: string,
    positionMs: number,
  ): Promise<void> {
    const sources = await this.resolveSources(entries);
    await this.send('audio_load', { entries, startEntryId, positionMs, sources });
  }

  async replaceQueue(entries: readonly QueueEntry[], currentEntryId: string): Promise<void> {
    const sources = await this.resolveSources(entries);
    await this.send('audio_replace_queue', { entries, currentEntryId, sources });
  }

  async addToEnd(entries: readonly QueueEntry[]): Promise<void> {
    const sources = await this.resolveSources(entries);
    await this.send('audio_add_to_end', { entries, sources });
  }

  async playNext(entries: readonly QueueEntry[]): Promise<void> {
    const sources = await this.resolveSources(entries);
    await this.send('audio_play_next', { entries, sources });
  }

  play(): Promise<void> {
    return this.send('audio_play');
  }
  pause(): Promise<void> {
    return this.send('audio_pause');
  }
  stop(): Promise<void> {
    return this.send('audio_stop');
  }
  seek(positionMs: number): Promise<void> {
    return this.send('audio_seek', { positionMs });
  }
  next(): Promise<void> {
    return this.send('audio_next');
  }
  previous(): Promise<void> {
    return this.send('audio_previous');
  }
  setShuffle(enabled: boolean): Promise<void> {
    return this.send('audio_set_shuffle', { enabled });
  }
  setRepeat(mode: Repeat): Promise<void> {
    return this.send('audio_set_repeat', { mode });
  }
  moveEntry(entryId: string, toIndex: number): Promise<void> {
    return this.send('audio_move_entry', { entryId, toIndex });
  }
  removeEntry(entryId: string): Promise<void> {
    return this.send('audio_remove_entry', { entryId });
  }
  clear(): Promise<void> {
    return this.send('audio_clear');
  }

  getState(): Promise<PlaybackState> {
    return this.bridge.invoke<PlaybackState>('audio_get_state');
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async dispose(): Promise<void> {
    this.stopListening?.();
    this.stopListening = null;
    this.listeners.clear();
    await Promise.resolve();
  }

  /** Native commands answer with the new state; it is delivered through the same revision filter. */
  private async send(command: string, args?: Record<string, unknown>): Promise<void> {
    const state = await this.bridge.invoke<PlaybackState>(command, args);
    if (state.revision > this.lastRevision) {
      this.lastRevision = state.revision;
      for (const listener of this.listeners) listener(state);
    }
  }
}
