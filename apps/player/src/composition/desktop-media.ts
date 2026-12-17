import { DiskFullError, type MediaFilesPort } from '@murimusic/offline';

function size(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid file size');
  return value;
}

export function desktopMedia(
  invoke: (path: string, operation: object) => Promise<unknown>,
): MediaFilesPort & { location(path: string): Promise<string> } {
  async function write(path: string, data: number[], append: boolean) {
    try {
      await invoke(path, { op: 'write', data, append });
    } catch (error) {
      if (error === 'full') throw new DiskFullError();
      throw error;
    }
  }
  return {
    async open(path, mode) {
      await write(path, [], mode === 'append');
      return {
        async write(chunk) {
          const limit = 64 * 1024;
          for (let offset = 0; offset < chunk.length; offset += limit)
            await write(path, Array.from(chunk.subarray(offset, offset + limit)), true);
        },
        close: () => Promise.resolve(),
      };
    },
    async size(path) {
      const value = await invoke(path, { op: 'size' });
      return value === null ? null : size(value);
    },
    async readHead(path, count) {
      const value = await invoke(path, { op: 'head', count });
      if (value === null) return null;
      if (
        !Array.isArray(value) ||
        !value.every((b) => typeof b === 'number' && Number.isInteger(b) && b >= 0 && b <= 255)
      )
        throw new Error('Invalid file header');
      return Uint8Array.from(value);
    },
    async rename(path, to) {
      await invoke(path, { op: 'rename', to });
    },
    async remove(path) {
      await invoke(path, { op: 'remove' });
    },
    async checksum(path) {
      const hash = await invoke(path, { op: 'checksum' });
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
        throw new Error('Invalid checksum');
      return hash;
    },
    async location(path) {
      const value = await invoke(path, { op: 'location' });
      if (typeof value !== 'string' || !value.endsWith('.mp3'))
        throw new Error('Invalid local file');
      return value;
    },
    async freeBytes() {
      return size(await invoke('', { op: 'free' }));
    },
  };
}
