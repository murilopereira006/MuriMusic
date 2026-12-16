/**
 * Typed application errors. They never carry URLs, credentials or raw server payloads, so they
 * are safe to log and to show after message translation.
 */
export type AppError =
  | { readonly kind: 'network' }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'tls' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'auth'; readonly code: number }
  | { readonly kind: 'incompatible_auth'; readonly code: number }
  | { readonly kind: 'permission'; readonly code?: number }
  | { readonly kind: 'not_found'; readonly code?: number }
  | { readonly kind: 'rate_limited'; readonly retryAfterMs?: number }
  | { readonly kind: 'server'; readonly status: number }
  | { readonly kind: 'unsupported'; readonly feature: string }
  | { readonly kind: 'protocol'; readonly detail: string }
  | { readonly kind: 'invalid_input'; readonly field: string }
  | { readonly kind: 'storage'; readonly detail: string }
  | { readonly kind: 'disk_full' }
  | { readonly kind: 'unknown' };

export type AppErrorKind = AppError['kind'];

const RETRYABLE: ReadonlySet<AppErrorKind> = new Set([
  'network',
  'timeout',
  'rate_limited',
  'server',
]);

export function isRetryable(error: AppError): boolean {
  return RETRYABLE.has(error.kind);
}

export function isAbortError(value: unknown): boolean {
  return (
    typeof value === 'object' && value !== null && 'name' in value && value.name === 'AbortError'
  );
}

/** Normalizes anything thrown at a boundary into a typed error without keeping its message. */
export function toAppError(thrown: unknown): AppError {
  return isAbortError(thrown) ? { kind: 'cancelled' } : { kind: 'unknown' };
}
