import { err, ok, type AppError, type Result } from '@murimusic/core';

export type BaseUrl = string;

export interface ParseBaseUrlOptions {
  /** Plain HTTP is only accepted as an explicit local mode chosen by the user. */
  readonly allowInsecureHttp?: boolean;
}

const invalid = (field: string): AppError => ({ kind: 'invalid_input', field: `baseUrl.${field}` });

/** Validates and normalizes the server address: keeps the subpath, drops trailing slashes. */
export function parseBaseUrl(
  input: string,
  options: ParseBaseUrlOptions = {},
): Result<BaseUrl, AppError> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return err(invalid('syntax'));
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return err(invalid('scheme'));
  if (url.username !== '' || url.password !== '') return err(invalid('credentials'));
  if (url.hash !== '') return err(invalid('fragment'));
  if (url.search !== '') return err(invalid('query'));
  if (url.protocol === 'http:' && options.allowInsecureHttp !== true)
    return err(invalid('insecure'));
  const path = url.pathname.replace(/\/+$/, '');
  return ok(`${url.protocol}//${url.host}${path}`);
}

/** `${base}/rest/${endpoint}.view` */
export function endpointUrl(base: BaseUrl, endpoint: string): string {
  return `${base}/rest/${endpoint}.view`;
}
