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

export type SizeUnit = 'b' | 'kb' | 'mb' | 'gb';

/** Decimal units (what storage settings of phones show). One decimal from MB up. */
export function sizeParts(bytes: number): { readonly unit: SizeUnit; readonly value: string } {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe >= 1e9) return { unit: 'gb', value: (safe / 1e9).toFixed(1) };
  if (safe >= 1e6) return { unit: 'mb', value: (safe / 1e6).toFixed(1) };
  if (safe >= 1e3) return { unit: 'kb', value: String(Math.round(safe / 1e3)) };
  return { unit: 'b', value: String(Math.round(safe)) };
}
