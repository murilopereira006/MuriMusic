import { err, ok, type AccountScope, type AppError, type Result } from '@murimusic/core';
import {
  OpenSubsonicSyncRemote,
  PlaylistDrafts,
  SyncJournal,
  SyncReconciler,
  type ConflictResolution,
  type FavoriteTarget,
  type PlaylistDraft,
  type RemoteApis,
  type SyncOp,
} from '@murimusic/offline';
import type { LocalStore } from '@murimusic/storage';
import { EMPTY_SYNC_VIEW, type SyncOpView, type SyncPort, type SyncView } from '@murimusic/ui';

export interface SyncServiceDeps {
  readonly store: LocalStore;
  readonly scope: AccountScope;
  readonly apis: RemoteApis;
  readonly isOffline: () => boolean;
  /** Called after a playlist was written on the server (re-align its downloads). */
  readonly onPlaylistApplied?: (playlistId: string) => Promise<void>;
}

const ERROR_KINDS: readonly AppError['kind'][] = [
  'invalid_input',
  'auth',
  'incompatible_auth',
  'network',
  'timeout',
  'tls',
  'unsupported',
  'protocol',
  'permission',
  'not_found',
  'rate_limited',
  'server',
  'storage',
  'disk_full',
  'cancelled',
  'unknown',
];
const asErrorKind = (value: string | undefined): AppError['kind'] | undefined =>
  ERROR_KINDS.find((kind) => kind === value);

/** Offline queue (favorites, listens, playlist drafts) plus the reconciliation on reconnect. */
export class SyncService implements SyncPort {
  private snapshot: SyncView = EMPTY_SYNC_VIEW;
  private running = false;
  private halted: SyncView['halted'] = null;
  /** Display names of queued favorites; ids alone would be meaningless to the user. */
  private readonly labels = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  private constructor(
    private readonly deps: SyncServiceDeps,
    private readonly journal: SyncJournal,
    private readonly drafts: PlaylistDrafts,
    private readonly reconciler: SyncReconciler,
  ) {
    this.snapshot = this.compute();
  }

  static async create(deps: SyncServiceDeps): Promise<Result<SyncService, AppError>> {
    const journal = await SyncJournal.open({ store: deps.store, scope: deps.scope });
    if (!journal.ok) return journal;
    const drafts = await PlaylistDrafts.open({ store: deps.store, scope: deps.scope });
    if (!drafts.ok) return drafts;
    const reconciler = new SyncReconciler({
      journal: journal.value,
      drafts: drafts.value,
      remote: new OpenSubsonicSyncRemote(deps.apis),
      ...(deps.onPlaylistApplied === undefined
        ? {}
        : { onPlaylistApplied: deps.onPlaylistApplied }),
    });
    return ok(new SyncService(deps, journal.value, drafts.value, reconciler));
  }

  isOffline(): boolean {
    return this.deps.isOffline();
  }

  getView(): SyncView {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async syncNow(): Promise<void> {
    this.running = true;
    this.refresh();
    try {
      const report = await this.reconciler.run();
      this.halted = report.halted;
    } finally {
      this.running = false;
      this.refresh();
    }
  }

  async retry(id: string): Promise<void> {
    if (this.drafts.get(id) !== null) await this.drafts.retry(id);
    else await this.journal.retry(id);
    this.refresh();
  }

  async discard(id: string): Promise<void> {
    if (this.drafts.get(id) !== null) await this.drafts.discard(id);
    else await this.journal.discard(id);
    this.refresh();
  }

  // ---- favorites queue ----

  async record(target: FavoriteTarget, id: string, starred: boolean, label: string): Promise<void> {
    this.labels.set(`${target}:${id}`, label);
    await this.journal.recordFavorite(target, id, starred);
    this.refresh();
  }

  async recordScrobble(trackId: string, listenedAtMs: number, label: string): Promise<void> {
    this.labels.set(`track:${trackId}`, label);
    await this.journal.recordScrobble(trackId, listenedAtMs);
    this.refresh();
  }

  // ---- playlist queue ----

  async createDraft(name: string, trackIds: readonly string[]): Promise<void> {
    await this.drafts.createDraft(name, trackIds);
    this.refresh();
  }

  async queueEdit(
    playlistId: string,
    edit: { rename?: string; removeIndex?: number; addTrackIds?: readonly string[] },
    base: { readonly name: string; readonly trackIds: readonly string[] },
  ): Promise<void> {
    const current = this.drafts.forPlaylist(playlistId);
    const name = edit.rename ?? current?.name ?? base.name;
    const trackIds = [...(current?.trackIds ?? base.trackIds)];
    if (edit.removeIndex !== undefined) trackIds.splice(edit.removeIndex, 1);
    if (edit.addTrackIds !== undefined) trackIds.push(...edit.addTrackIds);
    await this.drafts.editDraft(playlistId, base, { name, trackIds });
    this.refresh();
  }

  hasConflict(playlistId: string): boolean {
    return this.drafts.forPlaylist(playlistId)?.state === 'conflict';
  }

  async resolve(playlistId: string, choice: ConflictResolution): Promise<Result<void, AppError>> {
    const draft = this.drafts.forPlaylist(playlistId);
    if (draft === null) return err({ kind: 'not_found' });
    await this.drafts.resolve(draft.id, choice);
    this.refresh();
    if (choice !== 'keep_theirs' && !this.deps.isOffline()) await this.syncNow();
    return ok(undefined);
  }

  private refresh(): void {
    this.snapshot = this.compute();
    this.listeners.forEach((listener) => {
      listener();
    });
  }

  private compute(): SyncView {
    const ops: SyncOpView[] = [
      ...this.journal.all().map((op) => this.fromOp(op)),
      ...this.drafts.list().map((draft) => this.fromDraft(draft)),
    ];
    return { ops, running: this.running, halted: this.halted };
  }

  private fromOp(op: SyncOp): SyncOpView {
    const common = { id: op.id, state: op.state, error: asErrorKind(op.error) } as const;
    if (op.kind === 'favorite') {
      return {
        ...common,
        kind: 'favorite',
        target: this.labels.get(`${op.target}:${op.targetId}`) ?? op.targetId,
        starred: op.starred,
      };
    }
    return {
      ...common,
      kind: 'scrobble',
      target: this.labels.get(`track:${op.trackId}`) ?? op.trackId,
    };
  }

  private fromDraft(draft: PlaylistDraft): SyncOpView {
    return {
      id: draft.id,
      kind: 'playlist',
      state: draft.state === 'conflict' ? 'conflict' : draft.state,
      target: draft.name,
      error: asErrorKind(draft.error),
    };
  }
}
