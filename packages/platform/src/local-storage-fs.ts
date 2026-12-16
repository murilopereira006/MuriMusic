import type { FileSystemPort } from '@murimusic/storage';

/** Subset of the DOM `Storage` interface. */
export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Text file system backed by `localStorage`, for the browser test harness and development only.
 * Production uses private app storage (Capacitor Filesystem / Tauri). Never holds credentials.
 */
export class LocalStorageFileSystem implements FileSystemPort {
  constructor(
    private readonly storage: StorageLike,
    private readonly namespace: string,
  ) {}

  private key(path: string): string {
    return `${this.namespace}:${path}`;
  }

  readText(path: string): Promise<string | null> {
    return Promise.resolve(this.storage.getItem(this.key(path)));
  }

  writeText(path: string, content: string): Promise<void> {
    this.storage.setItem(this.key(path), content);
    return Promise.resolve();
  }

  rename(from: string, to: string): Promise<void> {
    const content = this.storage.getItem(this.key(from));
    if (content === null) return Promise.reject(new Error('rename: missing source'));
    if (this.storage.getItem(this.key(to)) !== null)
      return Promise.reject(new Error('rename: destination exists'));
    this.storage.setItem(this.key(to), content);
    this.storage.removeItem(this.key(from));
    return Promise.resolve();
  }

  remove(path: string): Promise<void> {
    this.storage.removeItem(this.key(path));
    return Promise.resolve();
  }

  ensureDir(): Promise<void> {
    return Promise.resolve();
  }

  list(prefix: string): Promise<string[]> {
    const start = this.key(prefix);
    const found: string[] = [];
    for (let index = 0; index < this.storage.length; index += 1) {
      const key = this.storage.key(index);
      if (key?.startsWith(start) === true) found.push(key.slice(this.namespace.length + 1));
    }
    return Promise.resolve(found);
  }
}
