/** `m:ss` or `h:mm:ss`. Negative and non finite values render as zero. */
export function formatDuration(ms: number | undefined): string {
  const total = Number.isFinite(ms) && ms !== undefined && ms > 0 ? Math.floor(ms / 1000) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = String(seconds).padStart(2, '0');
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${ss}`
    : `${String(minutes)}:${ss}`;
}
