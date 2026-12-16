import type { FileSystemPort } from './fs';
import type { SecureStore } from './vault';

/** In-memory file system with crash injection, used to prove the crash safety of the stores. */
export class MemoryFileSystem implements FileSystemPort {
  private readonly files = new Map<string, string>();
  private mutations = 0;
  private crashLimit: number | null = null;

  async readText(path: string): Promise<string | null> {
    await Promise.resolve();
    return this.files.get(path) ?? null;
  }

  async writeText(path: string, content: string): Promise<void> {
    await this.mutate(() => {
      this.files.set(path, content);
    });
  }

  async rename(from: string, to: string): Promise<void> {
    await this.mutate(() => {
      const content = this.files.get(from);
      if (content === undefined) throw new Error(`rename: missing source ${from}`);
      if (this.files.has(to)) throw new Error(`rename: destination exists ${to}`);
      this.files.delete(from);
      this.files.set(to, content);
    });
  }

  async remove(path: string): Promise<void> {
    await this.mutate(() => {
      this.files.delete(path);
    });
  }

  async ensureDir(): Promise<void> {
    await Promise.resolve();
  }

  async list(prefix: string): Promise<string[]> {
    await Promise.resolve();
    return this.paths().filter((p) => p.startsWith(prefix));
  }

  paths(): string[] {
    return [...this.files.keys()].sort();
  }

  /** Allows `count` more mutating operations, then simulates a process crash. */
  crashAfterMutations(count: number): void {
    this.mutations = 0;
    this.crashLimit = count;
  }

  /** Simulates restarting the process after a crash. */
  recover(): void {
    this.crashLimit = null;
  }

  corrupt(path: string, content: string): void {
    this.files.set(path, content);
  }

  private async mutate(apply: () => void): Promise<void> {
    await Promise.resolve();
    if (this.crashLimit !== null) {
      if (this.mutations >= this.crashLimit) throw new Error('simulated crash');
      this.mutations += 1;
    }
    apply();
  }
}

/** In-memory secure store for tests only. Production code must use a platform keystore. */
export class MemorySecureStore implements SecureStore {
  private readonly values = new Map<string, string>();

  get(key: string): Promise<string | null> {
    return Promise.resolve(this.values.get(key) ?? null);
  }

  set(key: string, value: string): Promise<void> {
    this.values.set(key, value);
    return Promise.resolve();
  }

  remove(key: string): Promise<void> {
    this.values.delete(key);
    return Promise.resolve();
  }

  keys(): string[] {
    return [...this.values.keys()];
  }
}
