import { DiskFullError, type BinarySink, type MediaFilesPort } from './media-files';

/** In-memory media storage with a configurable capacity, for deterministic tests. */
export class MemoryMediaFiles implements MediaFilesPort {
  readonly files = new Map<string, Uint8Array>();
  capacityBytes = Number.POSITIVE_INFINITY;

  private used(): number {
    let total = 0;
    for (const file of this.files.values()) total += file.length;
    return total;
  }

  async open(path: string, mode: 'truncate' | 'append'): Promise<BinarySink> {
    await Promise.resolve();
    if (mode === 'truncate' || !this.files.has(path)) this.files.set(path, new Uint8Array(0));
    return {
      write: async (chunk) => {
        await Promise.resolve();
        if (this.used() + chunk.length > this.capacityBytes) throw new DiskFullError();
        const current = this.files.get(path) ?? new Uint8Array(0);
        const next = new Uint8Array(current.length + chunk.length);
        next.set(current);
        next.set(chunk, current.length);
        this.files.set(path, next);
      },
      close: () => Promise.resolve(),
    };
  }

  async size(path: string): Promise<number | null> {
    await Promise.resolve();
    return this.files.get(path)?.length ?? null;
  }

  async readHead(path: string, bytes: number): Promise<Uint8Array | null> {
    await Promise.resolve();
    return this.files.get(path)?.slice(0, bytes) ?? null;
  }

  async rename(from: string, to: string): Promise<void> {
    await Promise.resolve();
    const file = this.files.get(from);
    if (file === undefined) throw new Error('rename: missing source');
    this.files.delete(from);
    this.files.set(to, file);
  }

  async remove(path: string): Promise<void> {
    await Promise.resolve();
    this.files.delete(path);
  }

  async checksum(path: string): Promise<string> {
    await Promise.resolve();
    const file = this.files.get(path);
    if (file === undefined) throw new Error('checksum: missing file');
    const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(file));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async freeBytes(): Promise<number> {
    await Promise.resolve();
    return Math.max(0, this.capacityBytes - this.used());
  }
}
