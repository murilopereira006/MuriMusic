/** Platform port for private file storage. Adapters live in `@murimusic/platform`. */
export interface FileSystemPort {
  /** Returns null when the file does not exist. */
  readText(path: string): Promise<string | null>;
  /** Writes (creating or replacing) a file. */
  writeText(path: string, content: string): Promise<void>;
  /** Renames within the same volume. Must fail if `to` exists on platforms that cannot replace. */
  rename(from: string, to: string): Promise<void>;
  /** Removes a file; missing files are not an error. */
  remove(path: string): Promise<void>;
  ensureDir(path: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}
