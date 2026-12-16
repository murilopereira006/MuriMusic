import type { PlaybackState, QueueEntry, Repeat } from '@murimusic/core';

/**
 * Port to the native audio engine (AVQueuePlayer, Media3 ExoPlayer, Rust/rodio). The engine owns
 * the queue and the playback clock; JavaScript only sends commands and mirrors the state it
 * reports. Queue edits are engine commands so "current entry removed" etc. stay consistent.
 */
export interface AudioEngine {
  load(entries: readonly QueueEntry[], startEntryId: string, positionMs: number): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  setShuffle(enabled: boolean): Promise<void>;
  setRepeat(mode: Repeat): Promise<void>;
  replaceQueue(entries: readonly QueueEntry[], currentEntryId: string): Promise<void>;
  addToEnd(entries: readonly QueueEntry[]): Promise<void>;
  playNext(entries: readonly QueueEntry[]): Promise<void>;
  moveEntry(entryId: string, toIndex: number): Promise<void>;
  removeEntry(entryId: string): Promise<void>;
  clear(): Promise<void>;
  getState(): Promise<PlaybackState>;
  subscribe(listener: (state: PlaybackState) => void): () => void;
  dispose(): Promise<void>;
}
