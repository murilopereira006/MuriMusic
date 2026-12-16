import type { AppError, Result } from '@murimusic/core';

export interface HttpRequest {
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** application/x-www-form-urlencoded body for POST. */
  readonly body?: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs: number;
}

/** Small metadata responses are read fully; binary media never goes through this type. */
export interface HttpResponse {
  readonly status: number;
  /** Header names are lower-cased. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface HttpTransport {
  send(request: HttpRequest): Promise<Result<HttpResponse, AppError>>;
}

export interface BinaryRequest {
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  /** Applies to receiving the response headers; body inactivity is handled by the consumer. */
  readonly timeoutMs: number;
}

export interface BinaryResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: ReadableStream<Uint8Array> | null;
}

/** Binary transport is deliberately separate: media is streamed, never loaded into memory. */
export interface BinaryTransport {
  open(request: BinaryRequest): Promise<Result<BinaryResponse, AppError>>;
}
