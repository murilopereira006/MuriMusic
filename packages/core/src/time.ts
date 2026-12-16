export const MS_PER_SECOND = 1000;

/** Converts protocol seconds to integer milliseconds. Invalid or negative input becomes 0. */
export function secondsToMs(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.round(seconds * MS_PER_SECOND);
}

export function msToSeconds(ms: number): number {
  return ms / MS_PER_SECOND;
}
