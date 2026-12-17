import {
  err,
  ok,
  type AppError,
  type Lyrics,
  type Quality,
  type Result,
  type Track,
} from '@murimusic/core';
import {
  EMPTY_DOWNLOADS_VIEW,
  type CollectionRef,
  type DownloadsPort,
  type DownloadsView,
} from '@murimusic/ui';
import type { DownloadsService } from './downloads-service';

export type DownloadsFactory = () => Promise<Result<DownloadsService, AppError>>;

/**
 * Stable port for the UI whose backing service belongs to the active account. It is empty when
 * signed out and rebuilt on account change, so one account never sees another's downloads.
 */
export class AccountDownloads implements DownloadsPort {
  private current: DownloadsService | null = null;
  private detach: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly factory: DownloadsFactory) {}

  async activate(): Promise<Result<void, AppError>> {
    this.deactivate(false);
    const created = await this.factory();
    if (!created.ok) {
      this.notify();
      return created;
    }
    this.current = created.value;
    this.detach = created.value.subscribe(() => {
      this.notify();
    });
    this.notify();
    return ok(undefined);
  }

  deactivate(notify = true): void {
    this.detach?.();
    this.detach = null;
    this.current = null;
    if (notify) this.notify();
  }

  getView(): DownloadsView {
    return this.current?.getView() ?? EMPTY_DOWNLOADS_VIEW;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  download(ref: CollectionRef, tracks: readonly Track[]): Promise<Result<void, AppError>> {
    return this.current?.download(ref, tracks) ?? Promise.resolve(err({ kind: 'auth', code: 40 }));
  }
  async remove(ref: CollectionRef): Promise<void> {
    await this.current?.remove(ref);
  }
  setQuality(quality: Quality): void {
    this.current?.setQuality(quality);
  }
  setWifiOnly(value: boolean): void {
    this.current?.setWifiOnly(value);
  }
  async clearCache(): Promise<void> {
    await this.current?.clearCache();
  }
  async pause(id: string): Promise<void> {
    await this.current?.pause(id);
  }
  async resume(id: string): Promise<void> {
    await this.current?.resume(id);
  }
  async retry(id: string): Promise<void> {
    await this.current?.retry(id);
  }
  async cancel(id: string): Promise<void> {
    await this.current?.cancel(id);
  }

  async localPath(id: string) {
    const service = this.current;
    const path = await service?.localPath(id);
    return service === this.current ? (path ?? null) : null;
  }
  downloadedAlbums() {
    return this.current?.downloadedAlbums() ?? [];
  }
  lyricsOf(trackId: string): Lyrics | null {
    return this.current?.lyricsOf(trackId) ?? null;
  }
  searchTracks(query: string): Track[] {
    return this.current?.searchTracks(query) ?? [];
  }

  private notify(): void {
    this.listeners.forEach((listener) => {
      listener();
    });
  }
}
