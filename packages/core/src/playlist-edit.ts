export interface PlaylistTrackEdit {
  /** Zero-based indices into the snapshot the edit was made against. */
  readonly removeIndices?: readonly number[];
  readonly addSongIds?: readonly string[];
}

/**
 * Applies an edit the way `updatePlaylist` does: all removals (by snapshot index) first, then the
 * additions appended in order. Duplicates are legitimate and preserved.
 */
export function applyPlaylistEdit(trackIds: readonly string[], edit: PlaylistTrackEdit): string[] {
  const removed = new Set(
    (edit.removeIndices ?? []).filter((i) => Number.isInteger(i) && i >= 0 && i < trackIds.length),
  );
  return [...trackIds.filter((_, index) => !removed.has(index)), ...(edit.addSongIds ?? [])];
}

export function sameSequence(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** What a client knew about a playlist when an edit was prepared (used to detect divergence). */
export interface PlaylistSnapshot {
  readonly playlistId: string;
  readonly changed?: string;
  readonly trackIds: readonly string[];
}
