import type { Quality } from '@murimusic/core';
import type { MediaFilesPort } from './media-files';
import type { MediaManifest } from './manifest';
import type { EnqueueItem } from './scheduler';

export type CollectionKind = 'album' | 'playlist' | 'track';

/** Albums and playlists share an id space on servers; the kind keeps them apart locally. */
export function collectionKey(kind: CollectionKind, id: string): string {
  return `${kind}:${id}`;
}

export interface CollectionProgress {
  readonly downloaded: number;
  readonly total: number;
}

export interface CollectionDownloadsDeps {
  readonly manifest: MediaManifest;
  readonly files: MediaFilesPort;
  readonly dir: string;
  readonly enqueue: (items: readonly EnqueueItem[]) => Promise<void>;
  /** Tracks that must survive garbage collection because they are playing right now. */
  readonly playingTrackIds: () => ReadonlySet<string>;
}

/** Ties downloaded tracks to the albums and playlists the user asked to keep offline. */
export class CollectionDownloads {
  constructor(private readonly deps: CollectionDownloadsDeps) {}

  async download(key: string, trackIds: readonly string[], quality: Quality): Promise<void> {
    await this.deps.manifest.setReference(key, trackIds);
    const missing = trackIds.filter((id) => this.deps.manifest.find(id, quality) === null);
    if (missing.length > 0) {
      await this.deps.enqueue(missing.map((trackId) => ({ trackId, quality })));
    }
  }

  /** Re-aligns a collection with its current server contents. */
  async sync(key: string, trackIds: readonly string[], quality: Quality): Promise<void> {
    await this.download(key, trackIds, quality);
    await this.collect();
  }

  async remove(key: string): Promise<void> {
    await this.deps.manifest.removeReference(key);
    await this.collect();
  }

  progress(key: string, quality: Quality): CollectionProgress {
    const tracks = this.deps.manifest.referencesOf(key);
    const downloaded = tracks.filter((id) => this.deps.manifest.find(id, quality) !== null).length;
    return { downloaded, total: tracks.length };
  }

  private async collect(): Promise<void> {
    const removed = await this.deps.manifest.collectGarbage({
      playingTrackIds: this.deps.playingTrackIds(),
    });
    for (const artifact of removed) {
      await this.deps.files.remove(`${this.deps.dir}/${artifact.fileName}`);
    }
  }
}
