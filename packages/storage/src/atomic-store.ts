import type { FileSystemPort } from './fs';

/** Raised when a stored value exists but neither the file nor its backup can be parsed. */
export class StoreCorruptionError extends Error {
  constructor(readonly key: string) {
    super(`store value is corrupt: ${key}`);
    this.name = 'StoreCorruptionError';
  }
}

export interface LocalStore {
  /** Returns null when the key has never been written. */
  read(key: string): Promise<unknown>;
  writeAtomic(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export function assertValidKey(key: string): void {
  if (!KEY_PATTERN.test(key) || key.includes('..')) {
    throw new Error(`Invalid store key: ${JSON.stringify(key)}`);
  }
}

/**
 * JSON store with crash-safe replacement: write temp, move current to backup, promote temp.
 * At every instant either the main file or the backup holds the last committed value.
 */
export class AtomicJsonStore implements LocalStore {
  constructor(
    private readonly fs: FileSystemPort,
    private readonly root: string,
  ) {}

  async read(key: string): Promise<unknown> {
    assertValidKey(key);
    const main = this.path(key, '.json');
    const mainRaw = await this.fs.readText(main);
    if (mainRaw !== null) {
      const parsed = tryParse(mainRaw);
      if (parsed.ok) return parsed.value;
    }
    const backupRaw = await this.fs.readText(this.path(key, '.json.bak'));
    if (backupRaw !== null) {
      const parsed = tryParse(backupRaw);
      if (parsed.ok) return parsed.value;
    }
    if (mainRaw !== null || backupRaw !== null) throw new StoreCorruptionError(key);
    return null;
  }

  async writeAtomic(key: string, value: unknown): Promise<void> {
    assertValidKey(key);
    const main = this.path(key, '.json');
    const backup = this.path(key, '.json.bak');
    const temp = this.path(key, '.json.tmp');
    const serialized = JSON.stringify(value);
    await this.fs.ensureDir(this.root);
    await this.fs.writeText(temp, serialized);
    await this.fs.remove(backup);
    if ((await this.fs.readText(main)) !== null) await this.fs.rename(main, backup);
    await this.fs.rename(temp, main);
  }

  async remove(key: string): Promise<void> {
    assertValidKey(key);
    for (const suffix of ['.json', '.json.bak', '.json.tmp']) {
      await this.fs.remove(this.path(key, suffix));
    }
  }

  private path(key: string, suffix: string): string {
    return `${this.root}/${key}${suffix}`;
  }
}

function tryParse(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false };
  }
}
