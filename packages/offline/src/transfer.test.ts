import { describe, expect, it } from 'vitest';
import { err, ok, type AppError, type Result } from '@murimusic/core';
import type { BinaryRequest, BinaryResponse, BinaryTransport } from '@murimusic/opensubsonic';
import { BinaryTransferAdapter } from './transfer';
import { MemoryMediaFiles } from './testing';

const bytes = (...n: number[]): Uint8Array => Uint8Array.from(n);

function streamOf(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
}

class FakeTransport implements BinaryTransport {
  readonly requests: BinaryRequest[] = [];
  constructor(private readonly respond: (r: BinaryRequest) => Result<BinaryResponse, AppError>) {}
  open(request: BinaryRequest): Promise<Result<BinaryResponse, AppError>> {
    this.requests.push(request);
    return Promise.resolve(this.respond(request));
  }
}

const reply = (
  status: number,
  headers: Record<string, string>,
  body: ReadableStream<Uint8Array> | null,
): Result<BinaryResponse, AppError> => ok({ status, headers, body });

describe('BinaryTransferAdapter', () => {
  it('streams a 200 response into the destination and reports progress', async () => {
    const files = new MemoryMediaFiles();
    const transport = new FakeTransport(() =>
      reply(200, { 'content-type': 'audio/mpeg' }, streamOf(bytes(1, 2), bytes(3))),
    );
    const seen: number[] = [];
    const result = await new BinaryTransferAdapter(transport, files).download({
      url: 'https://s.test/x',
      destPath: 'a.part',
      onProgress: (n) => seen.push(n),
    });
    expect(result).toEqual({
      ok: true,
      value: { status: 200, contentType: 'audio/mpeg', totalBytes: 3, resumed: false },
    });
    expect(files.files.get('a.part')).toEqual(bytes(1, 2, 3));
    expect(seen).toEqual([2, 3]);
  });

  it('resumes with a Range header only when the server answers 206 with a matching Content-Range', async () => {
    const files = new MemoryMediaFiles();
    files.files.set('a.part', bytes(1, 2));
    const transport = new FakeTransport(() =>
      reply(206, { 'content-range': 'bytes 2-3/4' }, streamOf(bytes(3, 4))),
    );
    const result = await new BinaryTransferAdapter(transport, files).download({
      url: 'u',
      destPath: 'a.part',
      resumeFrom: 2,
    });
    expect(transport.requests[0]?.headers?.['Range']).toBe('bytes=2-');
    expect(result.ok && result.value.resumed).toBe(true);
    expect(files.files.get('a.part')).toEqual(bytes(1, 2, 3, 4));
  });

  it('restarts from scratch when the server ignores Range and answers 200', async () => {
    const files = new MemoryMediaFiles();
    files.files.set('a.part', bytes(9, 9));
    const transport = new FakeTransport(() => reply(200, {}, streamOf(bytes(1, 2, 3))));
    const result = await new BinaryTransferAdapter(transport, files).download({
      url: 'u',
      destPath: 'a.part',
      resumeFrom: 2,
    });
    expect(result.ok && result.value.resumed).toBe(false);
    expect(files.files.get('a.part')).toEqual(bytes(1, 2, 3));
  });

  it('rejects a 206 whose Content-Range does not start at the resume offset', async () => {
    const files = new MemoryMediaFiles();
    files.files.set('a.part', bytes(1, 2));
    const transport = new FakeTransport(() =>
      reply(206, { 'content-range': 'bytes 0-3/4' }, streamOf(bytes(1, 2, 3, 4))),
    );
    const result = await new BinaryTransferAdapter(transport, files).download({
      url: 'u',
      destPath: 'a.part',
      resumeFrom: 2,
    });
    expect(result).toEqual(err({ kind: 'protocol', detail: 'range_mismatch' }));
    expect(files.files.get('a.part')).toEqual(bytes(1, 2));
  });

  it.each([
    [404, { kind: 'not_found' }],
    [401, { kind: 'auth', code: 401 }],
    [403, { kind: 'permission' }],
    [503, { kind: 'server', status: 503 }],
    [416, { kind: 'protocol', detail: 'range_unsatisfiable' }],
  ] as const)('maps HTTP %i to a typed error', async (status, expected) => {
    const transport = new FakeTransport(() => reply(status, {}, null));
    const result = await new BinaryTransferAdapter(transport, new MemoryMediaFiles()).download({
      url: 'u',
      destPath: 'a.part',
    });
    expect(result).toEqual(err(expected));
  });

  it('carries Retry-After on 429', async () => {
    const transport = new FakeTransport(() => reply(429, { 'retry-after': '7' }, null));
    const result = await new BinaryTransferAdapter(transport, new MemoryMediaFiles()).download({
      url: 'u',
      destPath: 'a.part',
    });
    expect(result).toEqual(err({ kind: 'rate_limited', retryAfterMs: 7000 }));
  });

  it('reports disk_full and keeps nothing beyond what fit', async () => {
    const files = new MemoryMediaFiles();
    files.capacityBytes = 2;
    const transport = new FakeTransport(() => reply(200, {}, streamOf(bytes(1, 2), bytes(3))));
    const result = await new BinaryTransferAdapter(transport, files).download({
      url: 'u',
      destPath: 'a.part',
    });
    expect(result).toEqual(err({ kind: 'disk_full' }));
  });

  it('maps a mid-stream failure to a network error and keeps the partial file', async () => {
    const files = new MemoryMediaFiles();
    let pulls = 0;
    const broken = new ReadableStream<Uint8Array>({
      pull(c) {
        pulls += 1;
        if (pulls === 1) c.enqueue(bytes(1));
        else c.error(new Error('reset'));
      },
    });
    const transport = new FakeTransport(() => reply(200, {}, broken));
    const result = await new BinaryTransferAdapter(transport, files).download({
      url: 'u',
      destPath: 'a.part',
    });
    expect(result).toEqual(err({ kind: 'network' }));
    expect(files.files.get('a.part')).toEqual(bytes(1));
  });

  it('returns cancelled when aborted before starting', async () => {
    const controller = new AbortController();
    controller.abort();
    const transport = new FakeTransport(() => reply(200, {}, streamOf(bytes(1))));
    const result = await new BinaryTransferAdapter(transport, new MemoryMediaFiles()).download({
      url: 'u',
      destPath: 'a.part',
      signal: controller.signal,
    });
    expect(result).toEqual(err({ kind: 'cancelled' }));
    expect(transport.requests).toHaveLength(0);
  });

  it('propagates transport errors', async () => {
    const transport = new FakeTransport(() => err({ kind: 'tls' }));
    const result = await new BinaryTransferAdapter(transport, new MemoryMediaFiles()).download({
      url: 'u',
      destPath: 'a.part',
    });
    expect(result).toEqual(err({ kind: 'tls' }));
  });
});
