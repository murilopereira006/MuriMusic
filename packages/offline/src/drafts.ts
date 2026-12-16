import {
  err,
  ok,
  sameSequence,
  type AccountScope,
  type AppError,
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

export interface PlaylistState {
  readonly name: string;
  readonly trackIds: readonly string[];
  readonly changed?: string | undefined;
}

export type DraftState = 'pending' | 'conflict' | 'uncertain' | 'failed';
export type ConflictResolution = 'keep_mine' | 'keep_theirs' | 'keep_both';

export interface PlaylistDraft {
  readonly id: string;
  /** `create`: a playlist that exists only locally. `edit`: changes to a known remote playlist. */
  readonly kind: 'create' | 'edit';
  readonly playlistId?: string | undefined;
  /** What the remote playlist looked like when the first local change was made. */
  readonly base?: PlaylistState | undefined;
  /** Desired state. */
  readonly name: string;
  readonly trackIds: readonly string[];
  readonly state: DraftState;
  readonly remote?: PlaylistState | undefined;
  readonly error?: string | undefined;
}

/** Divergence means someone changed the name or the track sequence since the snapshot. */
export function hasDiverged(base: PlaylistState, remote: PlaylistState): boolean {
  return base.name !== remote.name || !sameSequence(base.trackIds, remote.trackIds);
}

const stateSchema = z.object({
  name: z.string(),
  trackIds: z.array(z.string()),
  changed: z.string().optional(),
});
const draftSchema = z.object({
  id: z.string(),
  kind: z.enum(['create', 'edit']),
  playlistId: z.string().optional(),
  base: stateSchema.optional(),
  name: z.string(),
  trackIds: z.array(z.string()),
  state: z.enum(['pending', 'conflict', 'uncertain', 'failed']),
  remote: stateSchema.optional(),
  error: z.string().optional(),
});
const documentSchema = z.object({ drafts: z.array(draftSchema) });
type Document = z.infer<typeof documentSchema>;
const SPEC: VersionedSpec<Document> = { currentVersion: 1, schema: documentSchema, migrations: {} };

export interface DraftsDeps {
  readonly store: LocalStore;
  readonly scope: AccountScope;
  readonly newId?: () => string;
}

/** Playlist changes made while offline, kept until they can be applied without losing anything. */
export class PlaylistDrafts {
  private constructor(
    private readonly deps: DraftsDeps,
    private readonly storeKey: string,
    private readonly drafts: Map<string, PlaylistDraft>,
  ) {}

  static async open(deps: DraftsDeps): Promise<Result<PlaylistDrafts, AppError>> {
    const storeKey = `drafts-${await scopeDirName(deps.scope)}`;
    const loaded = await loadVersioned(deps.store, storeKey, SPEC);
    if (!loaded.ok) return err(loaded.error);
    return ok(
      new PlaylistDrafts(
        deps,
        storeKey,
        new Map((loaded.value?.drafts ?? []).map((d) => [d.id, d])),
      ),
    );
  }

  list(): readonly PlaylistDraft[] {
    return [...this.drafts.values()];
  }

  get(id: string): PlaylistDraft | null {
    return this.drafts.get(id) ?? null;
  }

  forPlaylist(playlistId: string): PlaylistDraft | null {
    return this.list().find((d) => d.kind === 'edit' && d.playlistId === playlistId) ?? null;
  }

  conflicts(): readonly PlaylistDraft[] {
    return this.list().filter((d) => d.state === 'conflict');
  }

  pendingCount(): number {
    return this.list().filter((d) => d.state === 'pending').length;
  }

  async createDraft(name: string, trackIds: readonly string[]): Promise<string> {
    const id = this.deps.newId?.() ?? crypto.randomUUID();
    this.drafts.set(id, { id, kind: 'create', name, trackIds: [...trackIds], state: 'pending' });
    await this.save();
    return id;
  }

  /** The snapshot of the first local change is kept; later edits only move the desired state. */
  async editDraft(playlistId: string, base: PlaylistState, desired: PlaylistState): Promise<void> {
    const existing = this.forPlaylist(playlistId);
    const snapshot = existing?.base ?? base;
    if (!hasDiverged(snapshot, desired)) {
      if (existing !== null) this.drafts.delete(existing.id);
    } else {
      const id = existing?.id ?? this.deps.newId?.() ?? crypto.randomUUID();
      this.drafts.set(id, {
        ...(existing ?? { state: 'pending' as const }),
        id,
        kind: 'edit',
        playlistId,
        base: snapshot,
        name: desired.name,
        trackIds: [...desired.trackIds],
        state: existing?.state === 'conflict' ? 'conflict' : 'pending',
      });
    }
    await this.save();
  }

  async markConflict(id: string, remote: PlaylistState): Promise<void> {
    await this.patch(id, { state: 'conflict', remote, error: undefined });
  }

  async markUncertain(id: string): Promise<void> {
    await this.patch(id, { state: 'uncertain', error: undefined });
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this.patch(id, { state: 'failed', error });
  }

  async retry(id: string): Promise<void> {
    await this.patch(id, { state: 'pending', error: undefined });
  }

  async markSynced(id: string): Promise<void> {
    this.drafts.delete(id);
    await this.save();
  }

  async discard(id: string): Promise<void> {
    await this.markSynced(id);
  }

  async resolve(id: string, resolution: ConflictResolution, copyName?: string): Promise<void> {
    const draft = this.drafts.get(id);
    if (draft?.state !== 'conflict') return;
    if (resolution === 'keep_theirs') {
      this.drafts.delete(id);
    } else if (resolution === 'keep_mine') {
      this.drafts.set(id, {
        ...draft,
        base: draft.remote ?? draft.base,
        remote: undefined,
        state: 'pending',
      });
    } else {
      this.drafts.set(id, {
        id,
        kind: 'create',
        name: copyName ?? `${draft.name} (offline)`,
        trackIds: draft.trackIds,
        state: 'pending',
      });
    }
    await this.save();
  }

  private async patch(id: string, patch: Partial<PlaylistDraft>): Promise<void> {
    const draft = this.drafts.get(id);
    if (draft === undefined) return;
    this.drafts.set(id, { ...draft, ...patch });
    await this.save();
  }

  private async save(): Promise<void> {
    const saved = await saveVersioned(this.deps.store, this.storeKey, SPEC, {
      drafts: this.list().map((d) => toDocument(d)),
    });
    if (!saved.ok) throw new Error('drafts write failed');
  }
}

function toDocument(draft: PlaylistDraft): z.infer<typeof draftSchema> {
  return JSON.parse(JSON.stringify(draft)) as z.infer<typeof draftSchema>;
}
