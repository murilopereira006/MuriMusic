import type { PlaybackState, QueueEntry } from '@murimusic/core';

export function currentEntry(view: PlaybackState): QueueEntry | null {
  if (view.currentEntryId === null) return null;
  return view.queue.find((entry) => entry.entryId === view.currentEntryId) ?? null;
}

export const isActive = (status: PlaybackState['status']): boolean =>
  status === 'playing' || status === 'buffering' || status === 'loading';
