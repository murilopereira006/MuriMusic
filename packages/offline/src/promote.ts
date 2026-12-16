import { err, ok, type AppError, type Result } from '@murimusic/core';
import type { MediaFilesPort } from './media-files';
import type { MediaManifest } from './manifest';
import type { DownloadJob } from './scheduler';
import type { TransferOutcome } from './transfer';

const INVALID_MEDIA: AppError = { kind: 'protocol', detail: 'invalid_media' };
const HEAD_BYTES = 4;

/** ID3v2 header or an MPEG audio frame sync. FLAC, ZIP, XML, JSON and HTML never match. */
export function looksLikeMp3(head: Uint8Array): boolean {
  if (head.length < HEAD_BYTES) return false;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return true;
  const second = head[1];
  return head[0] === 0xff && second !== undefined && (second & 0xe0) === 0xe0;
}

function acceptableContentType(contentType: string | null): boolean {
  if (contentType === null) return true;
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return type === 'audio/mpeg' || type === 'audio/mp3' || type === 'application/octet-stream';
}

export interface FinalizerDeps {
  readonly files: MediaFilesPort;
  readonly manifest: MediaManifest;
  readonly dir: string;
}

/**
 * Validates a finished `.part` file and promotes it with an atomic rename. Anything that is not
 * the requested MP3 (an error document, a different codec, a short body) is deleted, never kept.
 */
export function createFinalizer(
  deps: FinalizerDeps,
): (
  job: DownloadJob,
  partPath: string,
  outcome: TransferOutcome,
) => Promise<Result<void, AppError>> {
  const { files, manifest, dir } = deps;

  return async (job, partPath, outcome) => {
    const reject = async (error: AppError): Promise<Result<void, AppError>> => {
      await files.remove(partPath);
      return err(error);
    };

    const size = await files.size(partPath);
    if (size === null || size === 0) return reject(INVALID_MEDIA);
    if (size !== outcome.totalBytes) return reject({ kind: 'protocol', detail: 'size_mismatch' });
    if (!acceptableContentType(outcome.contentType)) return reject(INVALID_MEDIA);
    const head = await files.readHead(partPath, HEAD_BYTES);
    if (head === null || !looksLikeMp3(head)) return reject(INVALID_MEDIA);

    const fileName = `${job.fileStem}.mp3`;
    const finalPath = `${dir}/${fileName}`;
    const checksum = await files.checksum(partPath);
    await files.rename(partPath, finalPath);
    try {
      await manifest.addArtifact({
        trackId: job.trackId,
        quality: job.quality,
        fileName,
        sizeBytes: size,
        checksum,
      });
    } catch {
      await files.remove(finalPath);
      return err({ kind: 'storage', detail: 'manifest_write_failed' });
    }
    return ok(undefined);
  };
}
