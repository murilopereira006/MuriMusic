import {
  err,
  ok,
  DEFAULT_DOWNLOAD_QUALITY,
  type AccountScope,
  type AppError,
  type Lyrics,
  type Quality,
  type Result,
  type Track,
} from '@murimusic/core';
import {
  BinaryTransferAdapter,
  CacheManager,
  CollectionDownloads,
  DEFAULT_CACHE_BUDGET_BYTES,
  DownloadScheduler,
  MediaManifest,
  OfflineLibrary,
  collectionKey,
  createFinalizer,
  planDownload,
  type MediaFilesPort,
} from '@murimusic/offline';
import type { BinaryTransport, SubsonicClient } from '@murimusic/opensubsonic';
import type { LocalStore } from '@murimusic/storage';
import type {
  CollectionRef,
  CollectionProgressView,
  DownloadsPort,
  DownloadsView,
} from '@murimusic/ui';

/** Small synchronous preference store (localStorage on the web, preferences plugin on devices). */
export interface DownloadsKeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface DownloadsServiceDeps {
  readonly store: LocalStore;
  readonly scope: AccountScope;
  readonly files: MediaFilesPort;
  readonly binary: BinaryTransport;
  /** Private directory for media, `.part` files and cached metadata. */
  readonly dir: string;
  readonly client: () => SubsonicClient;
  readonly canDownload: () => boolean;
  readonly prefs: DownloadsKeyValue;
  readonly playingTrackIds: () => ReadonlySet<string>;
  /** Best effort: lyrics are stored next to the media so they work offline. */
  readonly fetchLyrics?: (track: Track) => Promise<Result<Lyrics | null, AppError>>;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
}

const QUALITIES: readonly Quality[] = ['economical', 'normal', 'high'];
const isQuality = (value: string): value is Quality => QUALITIES.some((q) => q === value);

const QUALITY_KEY = 'muri.download.quality';
const WIFI_KEY = 'muri.download.wifiOnly';

/** Composes the offline package into the single port the UI consumes. */
export class DownloadsService implements DownloadsPort {
  private snapshot: DownloadsView;
  private readonly listeners = new Set<() => void>();

  private constructor(
    private readonly deps: DownloadsServiceDeps,
    private readonly scheduler: DownloadScheduler,
    private readonly manifest: MediaManifest,
    private readonly library: OfflineLibrary,
    private readonly collections: CollectionDownloads,
    private readonly cache: CacheManager,
    private quality: Quality,
    private wifiOnly: boolean,
  ) {
    this.snapshot = this.compute();
    scheduler.subscribe(() => {
      this.refresh();
    });
  }

  static async create(deps: DownloadsServiceDeps): Promise<Result<DownloadsService, AppError>> {
    const manifest = await MediaManifest.open(deps.store, deps.scope);
    if (!manifest.ok) return manifest;
    const library = await OfflineLibrary.open({
      store: deps.store,
      scope: deps.scope,
      files: deps.files,
      dir: deps.dir,
    });
    if (!library.ok) return library;

    const savedQuality = deps.prefs.getItem(QUALITY_KEY);
    const quality: Quality =
      savedQuality !== null && isQuality(savedQuality) ? savedQuality : DEFAULT_DOWNLOAD_QUALITY;
    const wifiOnly = deps.prefs.getItem(WIFI_KEY) !== 'false';

    const scheduler = await DownloadScheduler.open({
      store: deps.store,
      scope: deps.scope,
      transfer: new BinaryTransferAdapter(deps.binary, deps.files),
      files: deps.files,
      dir: deps.dir,
      planUrl: (job) => {
        const plan = planDownload(deps.client(), job.trackId, job.quality, {
          downloadAllowed: deps.canDownload(),
          streamFallbackAllowed: false,
        });
        return plan.ok ? ok(plan.value.url) : plan;
      },
      finalize: createFinalizer({ files: deps.files, manifest: manifest.value, dir: deps.dir }),
      sleep: deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
      random: deps.random ?? Math.random,
    });
    if (!scheduler.ok) return scheduler;
    scheduler.value.setWifiOnly(wifiOnly);

    const collections = new CollectionDownloads({
      manifest: manifest.value,
      files: deps.files,
      dir: deps.dir,
      enqueue: (items) => scheduler.value.enqueue(items),
      playingTrackIds: deps.playingTrackIds,
    });
    const cache = new CacheManager({
      manifest: manifest.value,
      files: deps.files,
      dir: deps.dir,
      playingTrackIds: deps.playingTrackIds,
    });
    return ok(
      new DownloadsService(
        deps,
        scheduler.value,
        manifest.value,
        library.value,
        collections,
        cache,
        quality,
        wifiOnly,
      ),
    );
  }

  getView(): DownloadsView {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Resolves when no transfer is running. */
  settled(): Promise<void> {
    return this.scheduler.idle().then(() => {
      this.refresh();
    });
  }

  async download(ref: CollectionRef, tracks: readonly Track[]): Promise<Result<void, AppError>> {
    if (!this.deps.canDownload()) return err({ kind: 'permission' });
    await this.library.upsertTracks(tracks);
    await this.collections.download(
      collectionKey(ref.kind, ref.id),
      tracks.map((t) => t.id),
      this.quality,
    );
    this.refresh();
    await this.storeLyrics(tracks);
    return ok(undefined);
  }

  lyricsOf(trackId: string): Lyrics | null {
    return this.library.lyricsOf(trackId);
  }

  private async storeLyrics(tracks: readonly Track[]): Promise<void> {
    const fetch = this.deps.fetchLyrics;
    if (fetch === undefined) return;
    for (const track of tracks) {
      if (this.library.lyricsOf(track.id) !== null) continue;
      const found = await fetch(track);
      if (found.ok && found.value !== null) await this.library.setLyrics(track.id, found.value);
    }
  }

  async remove(ref: CollectionRef): Promise<void> {
    await this.collections.remove(collectionKey(ref.kind, ref.id));
    await this.library.prune(this.manifest);
    this.refresh();
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.deps.prefs.setItem(QUALITY_KEY, quality);
    this.refresh();
  }

  setWifiOnly(value: boolean): void {
    this.wifiOnly = value;
    this.deps.prefs.setItem(WIFI_KEY, String(value));
    this.scheduler.setWifiOnly(value);
    this.refresh();
  }

  /** Forwarded from the platform connectivity monitor. */
  setNetwork(state: { online: boolean; unmetered: boolean }): void {
    this.scheduler.setNetwork(state);
  }

  async clearCache(): Promise<void> {
    await this.cache.clear();
    await this.library.prune(this.manifest);
    this.refresh();
  }

  async enforceCacheBudget(): Promise<void> {
    await this.cache.enforce(DEFAULT_CACHE_BUDGET_BYTES);
    this.refresh();
  }

  pause = (jobId: string): Promise<void> => this.scheduler.pause(jobId);
  resume = (jobId: string): Promise<void> => this.scheduler.resume(jobId);
  retry = (jobId: string): Promise<void> => this.scheduler.retry(jobId);
  cancel = (jobId: string): Promise<void> => this.scheduler.cancel(jobId);

  async localPath(id: string): Promise<string | null> {
    const qualities: Quality[] = [this.quality, 'high', 'normal', 'economical'];
    for (const quality of new Set(qualities)) {
      const artifact = this.manifest.find(id, quality);
      if (!artifact) continue;
      const path = this.deps.dir + '/' + artifact.fileName;
      try {
        if (
          (await this.deps.files.size(path)) === artifact.sizeBytes &&
          (await this.deps.files.checksum(path)) === artifact.checksum
        )
          return path;
      } catch {
        continue;
      }
    }
    return null;
  }
  downloadedAlbums() {
    return this.library.albums(this.manifest);
  }

  searchTracks(query: string): Track[] {
    return this.library.search(query, this.manifest);
  }

  private refresh(): void {
    this.snapshot = this.compute();
    this.listeners.forEach((listener) => {
      listener();
    });
  }

  private compute(): DownloadsView {
    const tracks = this.library.tracks(this.manifest);
    const titles = new Map(tracks.map((t) => [t.id, t.title]));
    const collections: Record<string, CollectionProgressView> = {};
    for (const key of this.manifest.referenceKeys()) {
      collections[key] = this.collections.progress(key, this.quality);
    }
    return {
      tracks,
      quality: this.quality,
      wifiOnly: this.wifiOnly,
      jobs: this.scheduler.jobs().map((job) => ({
        id: job.id,
        trackId: job.trackId,
        title: titles.get(job.trackId) ?? job.trackId,
        state: job.state,
        ...(job.error === undefined ? {} : { error: job.error }),
      })),
      usage: this.cache.usage(),
      cacheBudgetBytes: DEFAULT_CACHE_BUDGET_BYTES,
      collections,
    };
  }
}
