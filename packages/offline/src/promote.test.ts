import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { err, ok } from '@murimusic/core';
import { flacStub, silentMp3, zipStub, SUBSONIC_XML_ERROR } from '../../../tests/fixtures/audio';
import { createFinalizer } from './promote';
import { MediaManifest } from './manifest';
import { MemoryMediaFiles } from './testing';
import type { DownloadJob } from './scheduler';
import type { TransferOutcome } from './transfer';

const SCOPE = { serverId: 'https://s.test', accountId: 'u' };
const JOB: DownloadJob = {
  id: 'j',
  trackId: 'track-1',
  quality: 'normal',
  fileStem: 'stem1',
  state: 'running',
  attempts: 0,
};
const outcome = (
  bytes: Uint8Array,
  contentType: string | null = 'audio/mpeg',
): TransferOutcome => ({
  status: 200,
  contentType,
  totalBytes: bytes.length,
  resumed: false,
});

async function setup(bytes: Uint8Array, manifestFails = false) {
  const files = new MemoryMediaFiles();
  files.files.set('media/stem1.part', bytes);
  const opened = await MediaManifest.open(new AtomicJsonStore(new MemoryFileSystem(), 'o'), SCOPE);
  if (!opened.ok) throw new Error('manifest');
  const manifest = opened.value;
  if (manifestFails) manifest.addArtifact = () => Promise.reject(new Error('boom'));
  return { files, manifest, finalize: createFinalizer({ files, manifest, dir: 'media' }) };
}

describe('createFinalizer', () => {
  it('promotes a valid MP3 atomically and records it in the manifest with its checksum', async () => {
    const mp3 = silentMp3({ bitrateKbps: 128, durationMs: 500 });
    const { files, manifest, finalize } = await setup(mp3);
    const result = await finalize(JOB, 'media/stem1.part', outcome(mp3));
    expect(result).toEqual(ok(undefined));
    expect(files.files.has('media/stem1.part')).toBe(false);
    expect(files.files.get('media/stem1.mp3')).toEqual(mp3);
    const artifact = manifest.find('track-1', 'normal');
    expect(artifact).toMatchObject({ fileName: 'stem1.mp3', sizeBytes: mp3.length });
    expect(artifact?.checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it('accepts an ID3-tagged MP3 and a generic octet-stream content type', async () => {
    const tagged = Uint8Array.from([
      0x49,
      0x44,
      0x33,
      3,
      0,
      0,
      0,
      0,
      0,
      0,
      ...new Array<number>(40).fill(0),
    ]);
    const { finalize } = await setup(tagged);
    expect(
      (await finalize(JOB, 'media/stem1.part', outcome(tagged, 'application/octet-stream'))).ok,
    ).toBe(true);
  });

  it.each([
    ['FLAC', flacStub(), 'audio/flac'],
    ['ZIP', zipStub(), 'application/zip'],
    ['XML error body', new TextEncoder().encode(SUBSONIC_XML_ERROR), 'text/xml'],
    ['JSON error body', new TextEncoder().encode('{"subsonic-response":{}}'), 'application/json'],
    ['HTML page', new TextEncoder().encode('<html></html>'), 'text/html'],
  ] as const)('rejects %s and deletes the part file', async (_name, body, type) => {
    const { files, manifest, finalize } = await setup(body);
    const result = await finalize(JOB, 'media/stem1.part', outcome(body, type));
    expect(result).toEqual(err({ kind: 'protocol', detail: 'invalid_media' }));
    expect(files.files.size).toBe(0);
    expect(manifest.list()).toEqual([]);
  });

  it('rejects valid MP3 bytes delivered with a non-audio content type', async () => {
    const mp3 = silentMp3({ bitrateKbps: 128, durationMs: 200 });
    const { finalize } = await setup(mp3);
    const result = await finalize(JOB, 'media/stem1.part', outcome(mp3, 'text/html'));
    expect(result.ok).toBe(false);
  });

  it('rejects an empty file', async () => {
    const { finalize } = await setup(new Uint8Array(0));
    expect((await finalize(JOB, 'media/stem1.part', outcome(new Uint8Array(0)))).ok).toBe(false);
  });

  it('rejects a truncated download whose size differs from the transferred bytes', async () => {
    const mp3 = silentMp3({ bitrateKbps: 128, durationMs: 500 });
    const { files, finalize } = await setup(mp3);
    const result = await finalize(JOB, 'media/stem1.part', {
      ...outcome(mp3),
      totalBytes: mp3.length + 10,
    });
    expect(result).toEqual(err({ kind: 'protocol', detail: 'size_mismatch' }));
    expect(files.files.size).toBe(0);
  });

  it('rolls the promoted file back when the manifest cannot be written', async () => {
    const mp3 = silentMp3({ bitrateKbps: 128, durationMs: 200 });
    const { files, finalize } = await setup(mp3, true);
    const result = await finalize(JOB, 'media/stem1.part', outcome(mp3));
    expect(result).toEqual(err({ kind: 'storage', detail: 'manifest_write_failed' }));
    expect(files.files.has('media/stem1.mp3')).toBe(false);
  });
});
