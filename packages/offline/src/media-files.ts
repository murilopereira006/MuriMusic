/** Binary sink for a partially downloaded file. */
export interface BinarySink {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

/** Thrown by adapters when the volume has no space left. */
export class DiskFullError extends Error {
  constructor() {
    super('disk full');
    this.name = 'DiskFullError';
  }
}

/** Private binary file storage. Native adapters live in `@murimusic/platform`. */
export interface MediaFilesPort {
  open(path: string, mode: 'truncate' | 'append'): Promise<BinarySink>;
  /** Size in bytes, or null when the file does not exist. */
  size(path: string): Promise<number | null>;
  /** First `bytes` bytes, or null when the file does not exist. */
  readHead(path: string, bytes: number): Promise<Uint8Array | null>;
  /** Atomic rename on the same volume; replaces an existing destination. */
  rename(from: string, to: string): Promise<void>;
  /** Missing files are not an error. */
  remove(path: string): Promise<void>;
  /** Lowercase hex SHA-256 of the whole file. */
  checksum(path: string): Promise<string>;
  freeBytes(): Promise<number>;
}
