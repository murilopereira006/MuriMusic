import { md5 } from '@noble/hashes/legacy.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { ParamList } from './params';

export type AuthMethod =
  | { readonly kind: 'password'; readonly username: string; readonly password: string }
  | { readonly kind: 'apiKey'; readonly apiKey: string };

export const SALT_BYTES = 16;

/**
 * MD5 is required by the legacy Subsonic token scheme only (token = md5(password + salt)).
 * It is a protocol compatibility hash, never used to store anything.
 */
export function md5Hex(input: string): string {
  return bytesToHex(md5(utf8ToBytes(input)));
}

export type RandomBytes = (length: number) => Uint8Array;

export const cryptoRandomBytes: RandomBytes = (length) =>
  crypto.getRandomValues(new Uint8Array(length));

/** Mutually exclusive auth parameters: user+salt+token, or API key alone. */
export function authParams(auth: AuthMethod, randomBytes: RandomBytes): ParamList {
  if (auth.kind === 'apiKey') return [['apiKey', auth.apiKey]];
  const salt = bytesToHex(randomBytes(SALT_BYTES));
  return [
    ['u', auth.username],
    ['s', salt],
    ['t', md5Hex(auth.password + salt)],
  ];
}
