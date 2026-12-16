import { scopeKey, type AccountScope } from '@murimusic/core';

const DIR_NAME_BYTES = 16;

/** Opaque, path-safe directory name for an account scope (never use raw ids as paths). */
export async function scopeDirName(scope: AccountScope): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scopeKey(scope)));
  return [...new Uint8Array(digest).slice(0, DIR_NAME_BYTES)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
