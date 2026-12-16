import {
  err,
  ok,
  type AccountScope,
  type AppError,
  type Quality,
  type Result,
} from '@murimusic/core';
import {
  loadVersioned,
  saveVersioned,
  scopeDirName,
  type LocalStore,
  type VersionedSpec,
} from '@murimusic/storage';
import { z } from 'zod';

export interface Artifact {
  readonly trackId: string;
  readonly quality: Quality;
  /** File name inside the account directory (never a path derived from ids). */
  readonly fileName: string;
  readonly sizeBytes: number;
  /** Local corruption check only; not proof of identity with the server. */
  readonly checksum: string;
  /** Epoch ms of the last playback; drives LRU eviction of unpinned artifacts. */
  readonly lastAccessMs?: number | undefined;
}

const artifactSchema = z.object({
  trackId: z.string(),
  quality: z.enum(['economical', 'normal', 'high']),
  fileName: z.string(),
  sizeBytes: z.number().int().min(0),
  checksum: z.string(),
  lastAccessMs: z.number().optional(),
});
const documentSchema = z.object({
  artifacts: z.array(artifactSchema),
  references: z.record(z.string(), z.array(z.string())),
});
type Document = z.infer<typeof documentSchema>;
const SPEC: VersionedSpec<Document> = { currentVersion: 1, schema: documentSchema, migrations: {} };

const keyOf = (trackId: string, quality: Quality): string => JSON.stringify([trackId, quality]);

/** Per-account index of downloaded artifacts and which collections reference them. */
export class MediaManifest {
  private constructor(
    private readonly store: LocalStore,
    private readonly storeKey: string,
    private readonly artifacts: Map<string, Artifact>,
    private readonly references: Map<string, readonly string[]>,
  ) {}

  static async open(
    store: LocalStore,
    scope: AccountScope,
  ): Promise<Result<MediaManifest, AppError>> {
    const storeKey = `manifest-${await scopeDirName(scope)}`;
    const loaded = await loadVersioned(store, storeKey, SPEC);
    if (!loaded.ok) return err(loaded.error);
    const doc = loaded.value ?? { artifacts: [], references: {} };
    return ok(
      new MediaManifest(
        store,
        storeKey,
        new Map(doc.artifacts.map((a) => [keyOf(a.trackId, a.quality), a])),
        new Map(Object.entries(doc.references)),
      ),
    );
  }

  find(trackId: string, quality: Quality): Artifact | null {
    return this.artifacts.get(keyOf(trackId, quality)) ?? null;
  }

  /** Tracks referenced by at least one collection (pinned: never evicted). */
  pinnedTrackIds(): ReadonlySet<string> {
    return new Set([...this.references.values()].flat());
  }

  async touch(trackId: string, quality: Quality, nowMs: number): Promise<void> {
    const current = this.find(trackId, quality);
    if (current === null) return;
    await this.addArtifact({ ...current, lastAccessMs: nowMs });
  }

  async removeArtifacts(artifacts: readonly Artifact[]): Promise<void> {
    if (artifacts.length === 0) return;
    await this.commit(() => {
      for (const a of artifacts) this.artifacts.delete(keyOf(a.trackId, a.quality));
    });
  }

  /** Ids of every collection that currently pins tracks. */
  referenceKeys(): readonly string[] {
    return [...this.references.keys()];
  }

  referencesOf(collectionId: string): readonly string[] {
    return this.references.get(collectionId) ?? [];
  }

  list(): readonly Artifact[] {
    return [...this.artifacts.values()];
  }

  /** Bulk-friendly variant; call `flush` afterwards. */
  addArtifactInMemory(artifact: Artifact): void {
    this.artifacts.set(keyOf(artifact.trackId, artifact.quality), artifact);
  }

  async addArtifact(artifact: Artifact): Promise<void> {
    await this.commit(() => {
      this.addArtifactInMemory(artifact);
    });
  }

  async setReference(collectionId: string, trackIds: readonly string[]): Promise<void> {
    await this.commit(() => {
      this.references.set(collectionId, [...trackIds]);
    });
  }

  async removeReference(collectionId: string): Promise<void> {
    await this.commit(() => {
      this.references.delete(collectionId);
    });
  }

  /** Removes artifacts that no collection references and that are not playing. */
  async collectGarbage(options: {
    readonly playingTrackIds: ReadonlySet<string>;
  }): Promise<Artifact[]> {
    const referenced = new Set([...this.references.values()].flat());
    const doomed = this.list().filter(
      (a) => !referenced.has(a.trackId) && !options.playingTrackIds.has(a.trackId),
    );
    if (doomed.length > 0) {
      await this.commit(() => {
        for (const a of doomed) this.artifacts.delete(keyOf(a.trackId, a.quality));
      });
    }
    return doomed;
  }

  async flush(): Promise<void> {
    await this.commit(() => undefined);
  }

  private async commit(mutate: () => void): Promise<void> {
    const before = { artifacts: new Map(this.artifacts), references: new Map(this.references) };
    mutate();
    const saved = await saveVersioned(this.store, this.storeKey, SPEC, {
      artifacts: this.list().map((a) => ({ ...a })),
      references: Object.fromEntries(this.references),
    });
    if (!saved.ok) {
      this.artifacts.clear();
      before.artifacts.forEach((v, k) => this.artifacts.set(k, v));
      this.references.clear();
      before.references.forEach((v, k) => this.references.set(k, v));
      throw new Error('manifest write failed');
    }
  }
}
