import { type AppError, type Result } from '@murimusic/core';
import { hasDiverged, type PlaylistDraft, type PlaylistDrafts, type PlaylistState } from './drafts';
import type { FavoriteTarget, SyncJournal, SyncOp } from './journal';

/** Narrow remote port: the OpenSubsonic adapter lives next to the API classes. */
export interface SyncRemote {
  setFavorite(
    target: FavoriteTarget,
    id: string,
    starred: boolean,
  ): Promise<Result<void, AppError>>;
  submitScrobble(
    trackId: string,
    listenedAtMs: number,
  ): Promise<Result<'sent' | 'uncertain', AppError>>;
  fetchPlaylist(id: string): Promise<Result<PlaylistState, AppError>>;
  replacePlaylist(
    id: string,
    change: { readonly name?: string; readonly trackIds: readonly string[] },
  ): Promise<Result<'applied' | 'not_applied' | 'uncertain' | 'conflict', AppError>>;
  createPlaylist(
    name: string,
    trackIds: readonly string[],
  ): Promise<Result<'created' | 'uncertain', AppError>>;
}

export type HaltReason = 'reauth_required' | 'unavailable';

export interface SyncReport {
  readonly sent: number;
  readonly failed: number;
  readonly uncertain: number;
  readonly draftsApplied: number;
  readonly conflicts: number;
  /** Set when the pass stopped early; everything not yet sent stays pending. */
  readonly halted: HaltReason | null;
}

export interface ReconcilerDeps {
  readonly journal: SyncJournal;
  readonly drafts: PlaylistDrafts;
  readonly remote: SyncRemote;
  /** Called after a playlist change reached the server, so its downloads can be re-aligned. */
  readonly onPlaylistApplied?: (playlistId: string) => Promise<void>;
}

type Classified = { readonly halt: HaltReason } | { readonly permanent: AppError['kind'] };

function classify(error: AppError): Classified {
  switch (error.kind) {
    case 'auth':
    case 'incompatible_auth':
      return { halt: 'reauth_required' };
    case 'network':
    case 'timeout':
    case 'tls':
    case 'server':
    case 'rate_limited':
    case 'cancelled':
      return { halt: 'unavailable' };
    default:
      return { permanent: error.kind };
  }
}

/** Replays offline changes on reconnect: journal first, in order, then playlist drafts. */
export class SyncReconciler {
  private inflight: Promise<SyncReport> | null = null;

  constructor(private readonly deps: ReconcilerDeps) {}

  run(): Promise<SyncReport> {
    this.inflight ??= this.pass().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async pass(): Promise<SyncReport> {
    const counts = { sent: 0, failed: 0, uncertain: 0, draftsApplied: 0, conflicts: 0 };
    const halted = (await this.sendJournal(counts)) ?? (await this.sendDrafts(counts));
    return { ...counts, halted };
  }

  private async sendJournal(counts: {
    sent: number;
    failed: number;
    uncertain: number;
  }): Promise<HaltReason | null> {
    for (const op of this.deps.journal.pending()) {
      const result = await this.send(op);
      if (!result.ok) {
        const c = classify(result.error);
        if ('halt' in c) return c.halt;
        await this.deps.journal.settle(op.id, { status: 'failed', error: c.permanent });
        counts.failed += 1;
      } else if (result.value === 'uncertain') {
        await this.deps.journal.settle(op.id, { status: 'uncertain' });
        counts.uncertain += 1;
      } else {
        await this.deps.journal.settle(op.id, { status: 'done' });
        counts.sent += 1;
      }
    }
    return null;
  }

  private async send(op: SyncOp): Promise<Result<'sent' | 'uncertain', AppError>> {
    if (op.kind === 'scrobble') return this.deps.remote.submitScrobble(op.trackId, op.listenedAtMs);
    const result = await this.deps.remote.setFavorite(op.target, op.targetId, op.starred);
    return result.ok ? { ok: true, value: 'sent' } : result;
  }

  private async sendDrafts(counts: {
    draftsApplied: number;
    conflicts: number;
    failed: number;
    uncertain: number;
  }): Promise<HaltReason | null> {
    for (const draft of this.deps.drafts.list().filter((d) => d.state === 'pending')) {
      const outcome = draft.kind === 'create' ? await this.create(draft) : await this.edit(draft);
      if (outcome.status === 'halt') return outcome.reason;
      if (outcome.status === 'applied') counts.draftsApplied += 1;
      else if (outcome.status === 'conflict') counts.conflicts += 1;
      else if (outcome.status === 'uncertain') counts.uncertain += 1;
      else if (outcome.status === 'failed') counts.failed += 1;
    }
    return null;
  }

  private async create(draft: PlaylistDraft): Promise<DraftOutcome> {
    const result = await this.deps.remote.createPlaylist(draft.name, draft.trackIds);
    if (!result.ok) return this.failDraft(draft.id, result.error);
    if (result.value === 'uncertain') {
      await this.deps.drafts.markUncertain(draft.id);
      return { status: 'uncertain' };
    }
    await this.deps.drafts.markSynced(draft.id);
    return { status: 'applied' };
  }

  private async edit(draft: PlaylistDraft): Promise<DraftOutcome> {
    const { playlistId, base } = draft;
    if (playlistId === undefined || base === undefined) {
      await this.deps.drafts.markFailed(draft.id, 'invalid_draft');
      return { status: 'failed' };
    }
    const remote = await this.deps.remote.fetchPlaylist(playlistId);
    if (!remote.ok) return this.failDraft(draft.id, remote.error);
    if (hasDiverged(base, remote.value)) return this.conflict(draft.id, remote.value);

    const renamed = draft.name !== remote.value.name;
    const result = await this.deps.remote.replacePlaylist(playlistId, {
      trackIds: draft.trackIds,
      ...(renamed ? { name: draft.name } : {}),
    });
    if (!result.ok) return this.failDraft(draft.id, result.error);
    switch (result.value) {
      case 'applied':
        await this.deps.drafts.markSynced(draft.id);
        await this.deps.onPlaylistApplied?.(playlistId);
        return { status: 'applied' };
      case 'conflict':
        return this.conflict(draft.id, remote.value);
      case 'uncertain':
        await this.deps.drafts.markUncertain(draft.id);
        return { status: 'uncertain' };
      case 'not_applied':
        // The server demonstrably did nothing: leave the draft pending for the next pass.
        return { status: 'retry_later' };
    }
  }

  private async conflict(id: string, remote: PlaylistState): Promise<DraftOutcome> {
    await this.deps.drafts.markConflict(id, remote);
    return { status: 'conflict' };
  }

  private async failDraft(id: string, error: AppError): Promise<DraftOutcome> {
    const c = classify(error);
    if ('halt' in c) return { status: 'halt', reason: c.halt };
    await this.deps.drafts.markFailed(id, c.permanent);
    return { status: 'failed' };
  }
}

type DraftOutcome =
  | { readonly status: 'applied' | 'conflict' | 'uncertain' | 'failed' | 'retry_later' }
  | { readonly status: 'halt'; readonly reason: HaltReason };
