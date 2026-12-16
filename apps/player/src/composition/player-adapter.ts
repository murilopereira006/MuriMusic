import type { PlayerController } from '@murimusic/audio';
import type { QueueEntry, Track } from '@murimusic/core';
import type { PlayerPort } from '@murimusic/ui';

/** Adapts the player controller (which mirrors the native engine) to the UI port. */
export function createPlayerPort(
  controller: PlayerController,
  newEntryId: () => string = () => crypto.randomUUID(),
): PlayerPort {
  const entriesOf = (tracks: readonly Track[]): QueueEntry[] =>
    tracks.map((track) => ({ entryId: newEntryId(), track }));

  return {
    getView: () => controller.getState(),
    subscribe: (listener) => controller.subscribe(listener),
    async playTracks(tracks, startIndex) {
      const entries = entriesOf(tracks);
      const start = entries[startIndex];
      if (start === undefined) return;
      await controller.load(entries, start.entryId);
      await controller.play();
    },
    toggle() {
      const { status } = controller.getState();
      const active = status === 'playing' || status === 'buffering' || status === 'loading';
      return active ? controller.pause() : controller.play();
    },
    next: () => controller.next(),
    previous: () => controller.previous(),
    seek: (positionMs) => controller.seek(positionMs),
    setShuffle: (enabled) => controller.setShuffle(enabled),
    setRepeat: (mode) => controller.setRepeat(mode),
    addToEnd: (tracks) => controller.addToEnd(entriesOf(tracks)),
    playNext: (tracks) => controller.playNext(entriesOf(tracks)),
    moveEntry: (entryId, toIndex) => controller.moveEntry(entryId, toIndex),
    removeEntry: (entryId) => controller.removeEntry(entryId),
    clear: () => controller.clear(),
    async jumpTo(entryId) {
      const { queue } = controller.getState();
      if (!queue.some((entry) => entry.entryId === entryId)) return;
      await controller.replaceQueue(queue, entryId);
      await controller.play();
    },
  };
}
