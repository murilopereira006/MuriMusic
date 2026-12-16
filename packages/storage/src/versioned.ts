import { err, ok, type AppError, type Result } from '@murimusic/core';
import { z } from 'zod';
import { StoreCorruptionError, type LocalStore } from './atomic-store';

const envelopeSchema = z.object({ version: z.number().int().min(1), data: z.unknown() });

export interface VersionedSpec<T> {
  readonly currentVersion: number;
  readonly schema: z.ZodType<T>;
  /** `migrations[n]` converts a version-n document into version n+1. */
  readonly migrations: Readonly<Record<number, (data: unknown) => unknown>>;
}

const storageError = (detail: string): AppError => ({ kind: 'storage', detail });

export async function loadVersioned<T>(
  store: LocalStore,
  key: string,
  spec: VersionedSpec<T>,
): Promise<Result<T | null, AppError>> {
  let raw: unknown;
  try {
    raw = await store.read(key);
  } catch (error) {
    return err(storageError(error instanceof StoreCorruptionError ? 'corrupt' : 'read_failed'));
  }
  if (raw === null) return ok(null);

  const envelope = envelopeSchema.safeParse(raw);
  if (!envelope.success) return err(storageError('invalid_envelope'));
  if (envelope.data.version > spec.currentVersion) return err(storageError('newer_version'));

  let data = envelope.data.data;
  for (let version = envelope.data.version; version < spec.currentVersion; version += 1) {
    const migrate = spec.migrations[version];
    if (migrate === undefined) return err(storageError('missing_migration'));
    data = migrate(data);
  }

  const parsed = spec.schema.safeParse(data);
  if (!parsed.success) return err(storageError('invalid_data'));

  if (envelope.data.version < spec.currentVersion) {
    const saved = await saveVersioned(store, key, spec, parsed.data);
    if (!saved.ok) return saved;
  }
  return ok(parsed.data);
}

export async function saveVersioned<T>(
  store: LocalStore,
  key: string,
  spec: VersionedSpec<T>,
  value: T,
): Promise<Result<void, AppError>> {
  try {
    await store.writeAtomic(key, { version: spec.currentVersion, data: value });
    return ok(undefined);
  } catch {
    return err(storageError('write_failed'));
  }
}
