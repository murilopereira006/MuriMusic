import type { AppError } from '@murimusic/core';

export type SyncOpKind = 'favorite' | 'scrobble' | 'playlist';
export type SyncOpState = 'pending' | 'uncertain' | 'failed' | 'conflict';

export interface SyncOpView {
  readonly id: string;
  readonly kind: SyncOpKind;
  readonly state: SyncOpState;
  /** Human readable subject (track title, playlist name). Never a URL or credential. */
  readonly target: string;
  /** For favorites: the desired end state. */
  readonly starred?: boolean | undefined;
  readonly error?: AppError['kind'] | undefined;
}

export interface SyncView {
  readonly ops: readonly SyncOpView[];
  readonly running: boolean;
  readonly halted: 'reauth_required' | 'unavailable' | null;
}

export const EMPTY_SYNC_VIEW: SyncView = { ops: [], running: false, halted: null };

export interface SyncPort {
  getView(): SyncView;
  subscribe(listener: () => void): () => void;
  syncNow(): Promise<void>;
  retry(id: string): Promise<void>;
  discard(id: string): Promise<void>;
}
