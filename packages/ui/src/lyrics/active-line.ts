import type { LyricLine } from '@murimusic/core';

/** Index of the last timed line that has already started, or -1. Order of `lines` is irrelevant. */
export function activeLineIndex(lines: readonly LyricLine[], positionMs: number): number {
  let best = -1;
  let bestStart = Number.NEGATIVE_INFINITY;
  lines.forEach((line, index) => {
    const start = line.startMs;
    if (start !== undefined && start <= positionMs && start >= bestStart) {
      best = index;
      bestStart = start;
    }
  });
  return best;
}
