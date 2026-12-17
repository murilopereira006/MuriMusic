import { expect, it } from 'vitest';
import { desktopMedia } from './desktop-media';
import { DiskFullError } from '@murimusic/offline';

it('persists chunks in order and maps disk errors', async () => {
  const events: object[] = [];
  const files = desktopMedia((_path, op) => {
    events.push(op);
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- Tauri rejects with a string code.
    if (events.length === 3) return Promise.reject('full');
    return Promise.resolve(null);
  });
  const sink = await files.open('media/x.part', 'truncate');
  await sink.write(new Uint8Array([2, 3]));
  expect(events).toEqual([
    { op: 'write', data: [], append: false },
    { op: 'write', data: [2, 3], append: true },
  ]);
  await expect(sink.write(new Uint8Array([4]))).rejects.toBeInstanceOf(DiskFullError);
});
