import type { PlaybackState, Repeat, Track } from '@murimusic/core';

/** Commands and state the UI uses. The native engine behind it is the single source of truth. */
export interface PlayerPort {
  getView(): PlaybackState;
  subscribe(listener: () => void): () => void;
  /** Replaces the queue with `tracks` and starts at `startIndex`. */
  playTracks(tracks: readonly Track[], startIndex: number): Promise<void>;
  toggle(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  setShuffle(enabled: boolean): Promise<void>;
  setRepeat(mode: Repeat): Promise<void>;
  addToEnd(tracks: readonly Track[]): Promise<void>;
  playNext(tracks: readonly Track[]): Promise<void>;
  moveEntry(entryId: string, toIndex: number): Promise<void>;
  removeEntry(entryId: string): Promise<void>;
  clear(): Promise<void>;
  /** Starts playing the queue entry with this id (keeps the queue as it is). */
  jumpTo(entryId: string): Promise<void>;
}
