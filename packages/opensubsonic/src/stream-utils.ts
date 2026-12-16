import { err, ok, type AppError, type Result } from '@murimusic/core';

/** Reads a stream into memory, aborting as soon as the limit is exceeded. Only for small payloads. */
export async function readLimited(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Result<Uint8Array, AppError>> {
  if (stream === null) return ok(new Uint8Array(0));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        return err({ kind: 'protocol', detail: 'too_large' });
      }
      chunks.push(value);
    }
  } catch {
    return err({ kind: 'network' });
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return ok(out);
}
