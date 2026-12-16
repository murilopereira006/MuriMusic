import { err, isRetryable, ok, type AppError, type Result } from '@murimusic/core';
import { authParams, cryptoRandomBytes, type AuthMethod, type RandomBytes } from './auth';
import { endpointUrl, type BaseUrl } from './base-url';
import { parseEnvelope, type ResponseBody } from './envelope';
import { mapHttpStatus } from './http-errors';
import { buildParams, type ParamList } from './params';
import type { HttpTransport } from './transport';

export const PROTOCOL_VERSION = '1.16.1';
export const CLIENT_NAME = 'MuriMusic';
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_RETRIES = 2;
const BACKOFF_BASE_MS = 500;
const DEFAULT_MAX_URL_LENGTH = 4000;

export interface ClientOptions {
  readonly baseUrl: BaseUrl;
  readonly auth: AuthMethod;
  readonly transport: HttpTransport;
  readonly userAgent?: string;
  readonly timeoutMs?: number;
  readonly maxRetries?: number;
  readonly randomBytes?: RandomBytes;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Uniform [0,1) source for backoff jitter. */
  readonly random?: () => number;
  /** The server announced the `formPost` extension (POST with form body is allowed). */
  readonly formPost?: boolean;
  /** URLs longer than this switch to POST (or fail) instead of being truncated. */
  readonly maxUrlLength?: number;
}

export interface CallOptions {
  readonly method?: 'GET' | 'POST';
  readonly signal?: AbortSignal;
  /** Safe to repeat. Defaults to true for GET and false for POST. */
  readonly idempotent?: boolean;
  /** `none` omits credentials (only for endpoints defined as unauthenticated). */
  readonly auth?: 'default' | 'none';
}

export class SubsonicClient {
  private readonly randomBytes: RandomBytes;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;

  constructor(private readonly options: ClientOptions) {
    this.randomBytes = options.randomBytes ?? cryptoRandomBytes;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? Math.random;
  }

  /** Whether POST form bodies may be used (extension `formPost`). */
  get supportsFormPost(): boolean {
    return this.options.formPost === true;
  }

  get authKind(): AuthMethod['kind'] {
    return this.options.auth.kind;
  }

  get username(): string | undefined {
    return this.options.auth.kind === 'password' ? this.options.auth.username : undefined;
  }

  async call(
    endpoint: string,
    params: ParamList,
    options: CallOptions = {},
  ): Promise<Result<ResponseBody, AppError>> {
    const method = options.method ?? 'GET';
    const idempotent = options.idempotent ?? method === 'GET';
    const maxRetries = idempotent ? (this.options.maxRetries ?? DEFAULT_MAX_RETRIES) : 0;

    let last: Result<ResponseBody, AppError> = err({ kind: 'unknown' });
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      last = await this.attempt(endpoint, params, method, options.signal, options.auth === 'none');
      if (last.ok || !isRetryable(last.error) || attempt === maxRetries) return last;
      await this.sleep(this.delayFor(last.error, attempt));
    }
    return last;
  }

  /**
   * Builds an ephemeral authenticated URL for binary endpoints (cover art, stream, download).
   * It must live in memory only: never persist it, log it or copy it to the clipboard.
   */
  buildUrl(endpoint: string, params: ParamList): string {
    const query = buildParams([
      ['v', PROTOCOL_VERSION],
      ['c', CLIENT_NAME],
      ...authParams(this.options.auth, this.randomBytes),
      ...params,
    ]);
    return `${endpointUrl(this.options.baseUrl, endpoint)}?${query.toString()}`;
  }

  private urlWith(endpoint: string, list: ParamList): string {
    return `${endpointUrl(this.options.baseUrl, endpoint)}?${buildParams(list).toString()}`;
  }

  private delayFor(error: AppError, attempt: number): number {
    if (error.kind === 'rate_limited' && error.retryAfterMs !== undefined)
      return error.retryAfterMs;
    return Math.round(BACKOFF_BASE_MS * 2 ** attempt * (0.5 + this.random()));
  }

  private async attempt(
    endpoint: string,
    params: ParamList,
    method: 'GET' | 'POST',
    signal: AbortSignal | undefined,
    anonymous: boolean,
  ): Promise<Result<ResponseBody, AppError>> {
    // Common parameters (and a fresh salt) are rebuilt for each attempt; specific ones travel in the body for POST.
    const common: ParamList = [
      ['v', PROTOCOL_VERSION],
      ['c', CLIENT_NAME],
      ['f', 'json'],
      ...(anonymous ? [] : authParams(this.options.auth, this.randomBytes)),
    ];
    let effectiveMethod = method;
    let url = this.urlWith(endpoint, [...common, ...(method === 'GET' ? params : [])]);
    if (method === 'GET' && url.length > (this.options.maxUrlLength ?? DEFAULT_MAX_URL_LENGTH)) {
      // Never truncate long id lists: use a form post when announced, otherwise refuse the operation.
      if (this.options.formPost !== true)
        return err({ kind: 'unsupported', feature: 'long_request' });
      effectiveMethod = 'POST';
      url = this.urlWith(endpoint, common);
    }
    const headers =
      this.options.userAgent === undefined ? undefined : { 'User-Agent': this.options.userAgent };
    const response = await this.options.transport.send({
      method: effectiveMethod,
      url,
      timeoutMs: this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      ...(headers === undefined ? {} : { headers }),
      ...(effectiveMethod === 'POST' ? { body: buildParams(params).toString() } : {}),
      ...(signal === undefined ? {} : { signal }),
    });
    if (!response.ok) return response;
    const { status, headers: responseHeaders, body } = response.value;
    if (status < 200 || status >= 300) {
      return err(mapHttpStatus(status, endpoint, responseHeaders['retry-after'], this.now()));
    }
    const envelope = parseEnvelope(body);
    return envelope.ok ? ok(envelope.value) : envelope;
  }
}
