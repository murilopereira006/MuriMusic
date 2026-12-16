import type { AppError } from '@murimusic/core';

/** Retry-After as delta-seconds or HTTP date, converted to a delay in ms. */
export function parseRetryAfter(value: string | undefined, nowMs: number): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? undefined : Math.max(0, date - nowMs);
}

/** Maps a non-success HTTP status of a metadata endpoint to a typed error. */
export function mapHttpStatus(
  status: number,
  endpoint: string,
  retryAfterHeader: string | undefined,
  nowMs: number,
): AppError {
  if (status === 400 || status === 405) return { kind: 'protocol', detail: 'invalid_request' };
  if (status === 401) return { kind: 'auth', code: 401 };
  if (status === 403) return { kind: 'permission' };
  if (status === 404 || status === 410 || status === 501)
    return { kind: 'unsupported', feature: endpoint };
  if (status === 429) {
    const retryAfterMs = parseRetryAfter(retryAfterHeader, nowMs);
    return retryAfterMs === undefined
      ? { kind: 'rate_limited' }
      : { kind: 'rate_limited', retryAfterMs };
  }
  if (status >= 500) return { kind: 'server', status };
  return { kind: 'protocol', detail: `http_${String(status)}` };
}
