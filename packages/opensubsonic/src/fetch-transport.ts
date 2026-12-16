import { err, isAbortError, ok, type AppError, type Result } from '@murimusic/core';
import type {
  BinaryRequest,
  BinaryResponse,
  BinaryTransport,
  HttpRequest,
  HttpResponse,
  HttpTransport,
} from './transport';

const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded';

/** Fetch based transport for the test harness and the web build. Never the production mobile path. */
export class FetchTransport implements HttpTransport, BinaryTransport {
  constructor(private readonly fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)) {}

  async send(request: HttpRequest): Promise<Result<HttpResponse, AppError>> {
    const headers: Record<string, string> = { ...request.headers };
    if (request.method === 'POST') headers['Content-Type'] = FORM_CONTENT_TYPE;
    const init: RequestInit = { method: request.method, headers };
    if (request.method === 'POST' && request.body !== undefined) init.body = request.body;

    return this.run(request.url, init, request.timeoutMs, request.signal, async (response) => ({
      status: response.status,
      headers: headerRecord(response.headers),
      body: await response.text(),
    }));
  }

  async open(request: BinaryRequest): Promise<Result<BinaryResponse, AppError>> {
    const init: RequestInit = { method: 'GET', headers: { ...request.headers } };
    return this.run(request.url, init, request.timeoutMs, request.signal, (response) =>
      Promise.resolve({
        status: response.status,
        headers: headerRecord(response.headers),
        body: response.body,
      }),
    );
  }

  private async run<T>(
    url: string,
    init: RequestInit,
    timeoutMs: number,
    external: AbortSignal | undefined,
    read: (response: Response) => Promise<T>,
  ): Promise<Result<T, AppError>> {
    if (external?.aborted === true) return err({ kind: 'cancelled' });
    const controller = new AbortController();
    const state = { timedOut: false };
    const onExternalAbort = (): void => {
      controller.abort();
    };
    external?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => {
      state.timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        ...init,
        redirect: 'manual',
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        return err({ kind: 'protocol', detail: 'redirect_blocked' });
      }
      return ok(await read(response));
    } catch (thrown) {
      if (isAbortError(thrown) || controller.signal.aborted) {
        return err(state.timedOut ? { kind: 'timeout' } : { kind: 'cancelled' });
      }
      return err({ kind: 'network' });
    } finally {
      clearTimeout(timer);
      external?.removeEventListener('abort', onExternalAbort);
    }
  }
}

function headerRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, name) => {
    record[name.toLowerCase()] = value;
  });
  return record;
}
