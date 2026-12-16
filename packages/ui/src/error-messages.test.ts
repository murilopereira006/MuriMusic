import type { AppError } from '@murimusic/core';
import { en, ptBR } from '@murimusic/i18n/messages';
import { describe, expect, it } from 'vitest';
import { errorMessageKey } from './error-messages';

const ALL: readonly AppError[] = [
  { kind: 'network' },
  { kind: 'timeout' },
  { kind: 'tls' },
  { kind: 'cancelled' },
  { kind: 'auth', code: 40 },
  { kind: 'incompatible_auth', code: 41 },
  { kind: 'permission' },
  { kind: 'not_found' },
  { kind: 'rate_limited' },
  { kind: 'server', status: 500 },
  { kind: 'unsupported', feature: 'x' },
  { kind: 'protocol', detail: 'x' },
  { kind: 'invalid_input', field: 'name' },
  { kind: 'storage', detail: 'x' },
  { kind: 'disk_full' },
  { kind: 'unknown' },
];

describe('errorMessageKey', () => {
  it('has a translated message for every kind of error', () => {
    for (const error of ALL) {
      const key = errorMessageKey(error);
      expect(key in en, key).toBe(true);
      expect(key in ptBR, key).toBe(true);
    }
  });

  it.each([
    ['baseUrl.syntax', 'error.baseUrl.syntax'],
    ['baseUrl.insecure', 'error.baseUrl.insecure'],
    ['baseUrl.scheme', 'error.baseUrl.scheme'],
    ['something.else', 'error.invalid_input'],
  ] as const)('maps invalid input %s to %s', (field, key) => {
    expect(errorMessageKey({ kind: 'invalid_input', field })).toBe(key);
  });

  it('never exposes error details in the message selection', () => {
    expect(errorMessageKey({ kind: 'protocol', detail: 'https://secret.example/?p=pw' })).toBe(
      'error.protocol',
    );
  });
});
