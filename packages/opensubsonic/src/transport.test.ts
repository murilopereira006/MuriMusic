import { afterEach, describe, expect, it, vi } from 'vitest';
import { err } from '@murimusic/core';
import { FetchTransport } from './fetch-transport';

type FetchFn = typeof fetch;

function recordingFetch(response: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl: FetchFn = (input, init) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      init: init ?? {},
    });
    return Promise.resolve(response());
  };
  return { impl, calls };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('FetchTransport (metadata)', () => {
  it('sends GET requests safely and normalizes the response', async () => {
    const { impl, calls } = recordingFetch(
      () =>
        new Response('{"a":1}', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    const transport = new FetchTransport(impl);
    const res = await transport.send({
      method: 'GET',
      url: 'https://x.test/rest/ping.view?v=1',
      timeoutMs: 1000,
    });
    expect(res).toEqual({
      ok: true,
      value: { status: 200, headers: { 'content-type': 'application/json' }, body: '{"a":1}' },
    });
    expect(calls[0]?.init).toMatchObject({
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      cache: 'no-store',
    });
    expect(calls[0]?.init.body).toBeUndefined();
  });

  it('sends POST bodies as urlencoded forms', async () => {
    const { impl, calls } = recordingFetch(() => new Response('{}'));
    await new FetchTransport(impl).send({
      method: 'POST',
      url: 'https://x.test/rest/updatePlaylist.view',
      body: 'id=a&id=b',
      timeoutMs: 1000,
    });
    const init = calls[0]?.init;
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('id=a&id=b');
    expect(new Headers(init?.headers).get('content-type')).toBe(
      'application/x-www-form-urlencoded',
    );
  });

  it('reports a timeout when the server never answers', async () => {
    vi.useFakeTimers();
    const hang: FetchFn = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const pending = new FetchTransport(hang).send({
      method: 'GET',
      url: 'https://x.test/a',
      timeoutMs: 15_000,
    });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await pending).toEqual(err({ kind: 'timeout' }));
  });

  it('distinguishes caller cancellation from timeout', async () => {
    const controller = new AbortController();
    const hang: FetchFn = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const pending = new FetchTransport(hang).send({
      method: 'GET',
      url: 'https://x.test/a',
      timeoutMs: 15_000,
      signal: controller.signal,
    });
    controller.abort();
    expect(await pending).toEqual(err({ kind: 'cancelled' }));
  });

  it('does not call the network when already cancelled', async () => {
    const { impl, calls } = recordingFetch(() => new Response('{}'));
    const controller = new AbortController();
    controller.abort();
    const res = await new FetchTransport(impl).send({
      method: 'GET',
      url: 'https://x.test/a',
      timeoutMs: 1000,
      signal: controller.signal,
    });
    expect(res).toEqual(err({ kind: 'cancelled' }));
    expect(calls).toHaveLength(0);
  });

  it('maps connection failures to a network error without leaking the url', async () => {
    const fail: FetchFn = () =>
      Promise.reject(new TypeError('fetch failed: https://x.test/secret?t=abc'));
    const res = await new FetchTransport(fail).send({
      method: 'GET',
      url: 'https://x.test/a',
      timeoutMs: 1000,
    });
    expect(res).toEqual(err({ kind: 'network' }));
  });

  it('refuses to follow redirects, which could carry credentials to another origin', async () => {
    const { impl } = recordingFetch(
      () => new Response(null, { status: 302, headers: { location: 'https://evil.test/' } }),
    );
    const res = await new FetchTransport(impl).send({
      method: 'GET',
      url: 'https://x.test/a',
      timeoutMs: 1000,
    });
    expect(res).toEqual(err({ kind: 'protocol', detail: 'redirect_blocked' }));
  });
});

describe('FetchTransport (binary)', () => {
  it('opens a stream without buffering the body', async () => {
    const { impl } = recordingFetch(
      () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        }),
    );
    const res = await new FetchTransport(impl).open({
      url: 'https://x.test/rest/stream.view?id=1',
      timeoutMs: 1000,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.status).toBe(200);
    expect(res.value.headers['content-type']).toBe('audio/mpeg');
    expect(res.value.body).toBeInstanceOf(ReadableStream);
    const chunk = await res.value.body?.getReader().read();
    expect(Array.from(chunk?.value ?? [])).toEqual([1, 2, 3]);
  });

  it('forwards range headers and honors cancellation', async () => {
    const { impl, calls } = recordingFetch(() => new Response(null, { status: 206 }));
    await new FetchTransport(impl).open({
      url: 'https://x.test/a',
      timeoutMs: 1000,
      headers: { Range: 'bytes=100-' },
    });
    expect(new Headers(calls[0]?.init.headers).get('range')).toBe('bytes=100-');
    const controller = new AbortController();
    controller.abort();
    const res = await new FetchTransport(impl).open({
      url: 'https://x.test/a',
      timeoutMs: 1000,
      signal: controller.signal,
    });
    expect(res).toEqual(err({ kind: 'cancelled' }));
  });
});
