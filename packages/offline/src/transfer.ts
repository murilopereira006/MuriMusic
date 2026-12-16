import { err, isAbortError, ok, type AppError, type Result } from '@murimusic/core';
import { parseRetryAfter, type BinaryTransport } from '@murimusic/opensubsonic';
import type { BinarySink, MediaFilesPort } from './media-files';

export interface TransferRequest {
  /** Ephemeral authenticated URL: never stored or logged. */
  readonly url: string;
  readonly destPath: string;
  /** Bytes already present in `destPath`; a Range request is attempted when > 0. */
  readonly resumeFrom?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (totalBytesOnDisk: number) => void;
}

export interface TransferOutcome {
  readonly status: number;
  readonly contentType: string | null;
  /** Total bytes now in `destPath`. */
  readonly totalBytes: number;
  readonly resumed: boolean;
}

/** Port implemented by the native transfer plugins and by the fetch adapter below. */
export interface TransferPort {
  download(request: TransferRequest): Promise<Result<TransferOutcome, AppError>>;
}

const HEADER_TIMEOUT_MS = 30_000;

function rangeStart(header: string | undefined): number | null {
  const match = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(header ?? '');
  return match?.[1] === undefined ? null : Number(match[1]);
}

function mapMediaStatus(status: number, retryAfter: string | undefined): AppError {
  if (status === 401) return { kind: 'auth', code: 401 };
  if (status === 403) return { kind: 'permission' };
  if (status === 404 || status === 410) return { kind: 'not_found' };
  if (status === 416) return { kind: 'protocol', detail: 'range_unsatisfiable' };
  if (status === 429) {
    const retryAfterMs = parseRetryAfter(retryAfter, Date.now());
    return retryAfterMs === undefined
      ? { kind: 'rate_limited' }
      : { kind: 'rate_limited', retryAfterMs };
  }
  if (status >= 500) return { kind: 'server', status };
  return { kind: 'protocol', detail: `http_${String(status)}` };
}

/** Streams media into private storage without loading it in memory. */
export class BinaryTransferAdapter implements TransferPort {
  constructor(
    private readonly transport: BinaryTransport,
    private readonly files: MediaFilesPort,
  ) {}

  async download(request: TransferRequest): Promise<Result<TransferOutcome, AppError>> {
    if (request.signal?.aborted === true) return err({ kind: 'cancelled' });
    const resumeFrom = request.resumeFrom ?? 0;
    const opened = await this.transport.open({
      url: request.url,
      timeoutMs: HEADER_TIMEOUT_MS,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
      ...(resumeFrom > 0 ? { headers: { Range: `bytes=${String(resumeFrom)}-` } } : {}),
    });
    if (!opened.ok) return opened;
    const response = opened.value;

    if (response.status !== 200 && response.status !== 206) {
      await response.body?.cancel().catch(() => undefined);
      return err(mapMediaStatus(response.status, response.headers['retry-after']));
    }
    let resumed = false;
    if (response.status === 206) {
      if (resumeFrom === 0 || rangeStart(response.headers['content-range']) !== resumeFrom) {
        await response.body?.cancel().catch(() => undefined);
        return err({ kind: 'protocol', detail: 'range_mismatch' });
      }
      resumed = true;
    }
    if (response.body === null) return err({ kind: 'protocol', detail: 'empty_body' });

    const sink = await this.files.open(request.destPath, resumed ? 'append' : 'truncate');
    let total = resumed ? resumeFrom : 0;
    const failure = await pump(response.body, sink, (n) => {
      total += n;
      request.onProgress?.(total);
    });
    if (failure !== null) return err(failure);
    return ok({
      status: response.status,
      contentType: response.headers['content-type'] ?? null,
      totalBytes: total,
      resumed,
    });
  }
}

async function pump(
  body: ReadableStream<Uint8Array>,
  sink: BinarySink,
  onChunk: (bytes: number) => void,
): Promise<AppError | null> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return null;
      await sink.write(value);
      onChunk(value.length);
    }
  } catch (thrown) {
    if (thrown instanceof Error && thrown.name === 'DiskFullError') return { kind: 'disk_full' };
    if (isAbortError(thrown)) return { kind: 'cancelled' };
    return { kind: 'network' };
  } finally {
    await reader.cancel().catch(() => undefined);
    await sink.close();
  }
}
