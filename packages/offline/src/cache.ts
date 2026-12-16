import type { MediaFilesPort } from './media-files';
import type { Artifact, MediaManifest } from './manifest';

/** 1 GB of opportunistic cache; explicitly downloaded (pinned) media is outside the budget. */
export const DEFAULT_CACHE_BUDGET_BYTES = 1_000_000_000;

export interface CacheManagerDeps {
  readonly manifest: MediaManifest;
  readonly files: MediaFilesPort;
  readonly dir: string;
  readonly playingTrackIds: () => ReadonlySet<string>;
}

export interface StorageUsage {
  readonly pinnedBytes: number;
  readonly cachedBytes: number;
}

/** LRU eviction of unpinned artifacts. Pinned and currently playing tracks are never removed. */
export class CacheManager {
  constructor(private readonly deps: CacheManagerDeps) {}

  usage(): StorageUsage {
    const pinned = this.deps.manifest.pinnedTrackIds();
    let pinnedBytes = 0;
    let cachedBytes = 0;
    for (const artifact of this.deps.manifest.list()) {
      if (pinned.has(artifact.trackId)) pinnedBytes += artifact.sizeBytes;
      else cachedBytes += artifact.sizeBytes;
    }
    return { pinnedBytes, cachedBytes };
  }

  async enforce(budgetBytes: number = DEFAULT_CACHE_BUDGET_BYTES): Promise<Artifact[]> {
    const candidates = this.evictable().sort(
      (a, b) => (a.lastAccessMs ?? 0) - (b.lastAccessMs ?? 0),
    );
    // Playing tracks still occupy space, so they count toward the budget but are never chosen.
    let total = this.usage().cachedBytes;
    const doomed: Artifact[] = [];
    for (const artifact of candidates) {
      if (total <= budgetBytes) break;
      doomed.push(artifact);
      total -= artifact.sizeBytes;
    }
    await this.remove(doomed);
    return doomed;
  }

  /** Removes every unpinned, non playing artifact ("clear cache"). */
  async clear(): Promise<Artifact[]> {
    const doomed = this.evictable();
    await this.remove(doomed);
    return doomed;
  }

  private evictable(): Artifact[] {
    const pinned = this.deps.manifest.pinnedTrackIds();
    const playing = this.deps.playingTrackIds();
    return this.deps.manifest
      .list()
      .filter((a) => !pinned.has(a.trackId) && !playing.has(a.trackId));
  }

  private async remove(artifacts: readonly Artifact[]): Promise<void> {
    await this.deps.manifest.removeArtifacts(artifacts);
    for (const artifact of artifacts) {
      await this.deps.files.remove(`${this.deps.dir}/${artifact.fileName}`);
    }
  }
}
