import { err, ok, type AppError, type Result } from '@murimusic/core';
import type { ConflictResolution, FavoriteTarget } from '@murimusic/offline';
import { EMPTY_SYNC_VIEW, type SyncPort, type SyncView } from '@murimusic/ui';
import type { FavoritesOfflineQueue, PlaylistOfflineQueue } from './library-adapters';
import type { SyncService } from './sync-service';

export type SyncFactory = () => Promise<Result<SyncService, AppError>>;

/** Stable sync port bound to the active account (empty when signed out). */
export class AccountSync implements SyncPort, FavoritesOfflineQueue, PlaylistOfflineQueue {
  private current: SyncService | null = null;
  private detach: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly factory: SyncFactory,
    private readonly offline: () => boolean,
  ) {}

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

  isOffline = (): boolean => this.offline();

  getView(): SyncView {
    return this.current?.getView() ?? EMPTY_SYNC_VIEW;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  async syncNow(): Promise<void> {
    await this.current?.syncNow();
  }
  async retry(id: string): Promise<void> {
    await this.current?.retry(id);
  }
  async discard(id: string): Promise<void> {
    await this.current?.discard(id);
  }

  async record(target: FavoriteTarget, id: string, starred: boolean, label: string): Promise<void> {
    await this.current?.record(target, id, starred, label);
  }
  async recordScrobble(trackId: string, listenedAtMs: number, label: string): Promise<void> {
    await this.current?.recordScrobble(trackId, listenedAtMs, label);
  }
  async createDraft(name: string, trackIds: readonly string[]): Promise<void> {
    await this.current?.createDraft(name, trackIds);
  }
  async queueEdit(
    playlistId: string,
    edit: { rename?: string; removeIndex?: number; addTrackIds?: readonly string[] },
    base: { readonly name: string; readonly trackIds: readonly string[] },
  ): Promise<void> {
    await this.current?.queueEdit(playlistId, edit, base);
  }
  hasConflict(playlistId: string): boolean {
    return this.current?.hasConflict(playlistId) ?? false;
  }
  resolve(playlistId: string, choice: ConflictResolution): Promise<Result<void, AppError>> {
    return (
      this.current?.resolve(playlistId, choice) ?? Promise.resolve(err({ kind: 'auth', code: 40 }))
    );
  }

  private notify(): void {
    this.listeners.forEach((listener) => {
      listener();
    });
  }
}
