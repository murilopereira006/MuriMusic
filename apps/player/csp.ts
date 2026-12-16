/**
 * Content Security Policy for the embedded web build.
 * Navidrome is user-configured, so network sources must allow any https: host; http: is allowed
 * because the user may opt in per login for a LAN server (the app enforces that consent itself).
 * No script from outside the bundle, no eval, no plugins, no inline scripts.
 */
export const BASE_DIRECTIVES = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:', 'blob:', 'https:', 'http:'],
  'media-src': ["'self'", 'blob:', 'https:', 'http:'],
  'font-src': ["'self'"],
  'connect-src': ["'self'", 'https:', 'http:', 'ipc:', 'http://ipc.localhost'],
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
} as const satisfies Record<string, readonly string[]>;

export function serializeCsp(extra: Record<string, readonly string[]> = {}): string {
  return Object.entries({ ...BASE_DIRECTIVES, ...extra })
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}

/** `frame-ancestors` is ignored in a meta tag, so only the Tauri header carries it. */
export const TAURI_CSP = serializeCsp({ 'frame-ancestors': ["'none'"] });
export const META_CSP = serializeCsp();
