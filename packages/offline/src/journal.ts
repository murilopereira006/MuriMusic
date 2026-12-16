import { err, ok, type AccountScope, type AppError, type Result } from '@murimusic/core';
import {
  loadVersioned,
  saveVersioned,
  scopeDirName,
  type LocalStore,
  type VersionedSpec,
} from '@murimusic/storage';
import { z } from 'zod';

export type FavoriteTarget = 'track' | 'album' | 'artist';
export type OpState = 'pending' | 'uncertain' | 'failed';

interface BaseOp {
  readonly id: string;
  readonly seq: number;
  readonly recordedAtMs: number;
  readonly state: OpState;
  /** Error kind of the last failure. */
  readonly error?: string | undefined;
}
export interface FavoriteOp extends BaseOp {
  readonly kind: 'favorite';
  readonly target: FavoriteTarget;
  readonly targetId: string;
  readonly starred: boolean;
}
export interface ScrobbleOp extends BaseOp {
  readonly kind: 'scrobble';
  readonly trackId: string;
  /** When the track was actually heard (epoch ms), never the time of the upload. */
  readonly listenedAtMs: number;
}
export type SyncOp = FavoriteOp | ScrobbleOp;

export type Settlement =
  | { readonly status: 'done' }
  | { readonly status: 'uncertain' }
  | { readonly status: 'failed'; readonly error: string };

export interface JournalSummary {
  readonly pending: number;
  readonly uncertain: number;
  readonly failed: number;
}

const base = {
  id: z.string(),
  seq: z.number().int(),
  recordedAtMs: z.number(),
  state: z.enum(['pending', 'uncertain', 'failed']),
  error: z.string().optional(),
};
const opSchema = z.discriminatedUnion('kind', [
  z.object({
    ...base,
    kind: z.literal('favorite'),
    target: z.enum(['track', 'album', 'artist']),
    targetId: z.string(),
    starred: z.boolean(),
  }),
  z.object({
    ...base,
    kind: z.literal('scrobble'),
    trackId: z.string(),
    listenedAtMs: z.number(),
  }),
]);
const documentSchema = z.object({ nextSeq: z.number().int(), ops: z.array(opSchema) });
type Document = z.infer<typeof documentSchema>;
const SPEC: VersionedSpec<Document> = { currentVersion: 1, schema: documentSchema, migrations: {} };

export interface JournalDeps {
  readonly store: LocalStore;
  readonly scope: AccountScope;
  readonly newId?: () => string;
  readonly now?: () => number;
}

/** Durable, per account queue of changes made offline (favorites and listens). */
export class SyncJournal {
  private constructor(
    private readonly deps: JournalDeps,
    private readonly storeKey: string,
    private ops: SyncOp[],
    private nextSeq: number,
  ) {}

  static async open(deps: JournalDeps): Promise<Result<SyncJournal, AppError>> {
    const storeKey = `journal-${await scopeDirName(deps.scope)}`;
    const loaded = await loadVersioned(deps.store, storeKey, SPEC);
    if (!loaded.ok) return err(loaded.error);
    const doc = loaded.value ?? { nextSeq: 0, ops: [] };
    return ok(new SyncJournal(deps, storeKey, doc.ops.map(fromDocument), doc.nextSeq));
  }

  all(): readonly SyncOp[] {
    return [...this.ops].sort((a, b) => a.seq - b.seq);
  }

  /** Operations still waiting to be sent, oldest first. */
  pending(): readonly SyncOp[] {
    return this.all().filter((op) => op.state === 'pending');
  }

  summary(): JournalSummary {
    const count = (state: OpState): number => this.ops.filter((op) => op.state === state).length;
    return { pending: count('pending'), uncertain: count('uncertain'), failed: count('failed') };
  }

  /** Only the final intent per target matters: earlier ones for the same target are replaced. */
  async recordFavorite(target: FavoriteTarget, targetId: string, starred: boolean): Promise<void> {
    this.ops = this.ops.filter(
      (op) => !(op.kind === 'favorite' && op.target === target && op.targetId === targetId),
    );
    this.ops.push({
      ...this.header(),
      kind: 'favorite',
      target,
      targetId,
      starred,
    });
    await this.save();
  }

  async recordScrobble(trackId: string, listenedAtMs: number): Promise<void> {
    const duplicate = this.ops.some(
      (op) => op.kind === 'scrobble' && op.trackId === trackId && op.listenedAtMs === listenedAtMs,
    );
    if (duplicate) return;
    this.ops.push({ ...this.header(), kind: 'scrobble', trackId, listenedAtMs });
    await this.save();
  }

  async settle(id: string, settlement: Settlement): Promise<void> {
    if (settlement.status === 'done') {
      this.ops = this.ops.filter((op) => op.id !== id);
    } else {
      this.replace(id, {
        state: settlement.status,
        error: settlement.status === 'failed' ? settlement.error : undefined,
      });
    }
    await this.save();
  }

  async retry(id: string): Promise<void> {
    this.replace(id, { state: 'pending', error: undefined });
    await this.save();
  }

  async discard(id: string): Promise<void> {
    this.ops = this.ops.filter((op) => op.id !== id);
    await this.save();
  }

  private header(): Pick<BaseOp, 'id' | 'seq' | 'recordedAtMs' | 'state'> {
    const seq = this.nextSeq;
    this.nextSeq += 1;
    return {
      id: this.deps.newId?.() ?? crypto.randomUUID(),
      seq,
      recordedAtMs: (this.deps.now ?? Date.now)(),
      state: 'pending',
    };
  }

  private replace(id: string, patch: Partial<BaseOp>): void {
    this.ops = this.ops.map((op) => (op.id === id ? { ...op, ...patch } : op));
  }

  private async save(): Promise<void> {
    const saved = await saveVersioned(this.deps.store, this.storeKey, SPEC, {
      nextSeq: this.nextSeq,
      ops: this.ops.map((op) => ({ ...op })),
    });
    if (!saved.ok) throw new Error('journal write failed');
  }
}

function fromDocument(op: z.infer<typeof opSchema>): SyncOp {
  return op;
}
