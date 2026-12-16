import type { AppError } from '@murimusic/core';
import type { MessageKey } from '@murimusic/i18n';

const BASE_URL_KEYS: Readonly<Record<string, MessageKey>> = {
  'baseUrl.syntax': 'error.baseUrl.syntax',
  'baseUrl.scheme': 'error.baseUrl.scheme',
  'baseUrl.credentials': 'error.baseUrl.credentials',
  'baseUrl.fragment': 'error.baseUrl.fragment',
  'baseUrl.query': 'error.baseUrl.query',
  'baseUrl.insecure': 'error.baseUrl.insecure',
};

/** Translation key for an application error. Errors carry no text, so nothing sensitive leaks. */
export function errorMessageKey(error: AppError): MessageKey {
  switch (error.kind) {
    case 'invalid_input':
      return BASE_URL_KEYS[error.field] ?? 'error.invalid_input';
    case 'auth':
      return 'error.auth';
    case 'incompatible_auth':
      return 'error.incompatible_auth';
    case 'network':
      return 'error.network';
    case 'timeout':
      return 'error.timeout';
    case 'tls':
      return 'error.tls';
    case 'unsupported':
      return 'error.unsupported';
    case 'protocol':
      return 'error.protocol';
    case 'permission':
      return 'error.permission';
    case 'not_found':
      return 'error.not_found';
    case 'rate_limited':
      return 'error.rate_limited';
    case 'server':
      return 'error.server';
    case 'storage':
      return 'error.storage';
    case 'disk_full':
      return 'error.disk_full';
    case 'cancelled':
      return 'error.cancelled';
    case 'unknown':
      return 'error.unknown';
  }
}

/** Same translation for a bare error kind (e.g. why a stored download job failed). */
export function errorKindMessageKey(kind: AppError['kind']): MessageKey {
  switch (kind) {
    case 'invalid_input':
      return 'error.invalid_input';
    case 'auth':
      return 'error.auth';
    case 'incompatible_auth':
      return 'error.incompatible_auth';
    case 'network':
      return 'error.network';
    case 'timeout':
      return 'error.timeout';
    case 'tls':
      return 'error.tls';
    case 'unsupported':
      return 'error.unsupported';
    case 'protocol':
      return 'error.protocol';
    case 'permission':
      return 'error.permission';
    case 'not_found':
      return 'error.not_found';
    case 'rate_limited':
      return 'error.rate_limited';
    case 'server':
      return 'error.server';
    case 'storage':
      return 'error.storage';
    case 'disk_full':
      return 'error.disk_full';
    case 'cancelled':
      return 'error.cancelled';
    case 'unknown':
      return 'error.unknown';
  }
}
