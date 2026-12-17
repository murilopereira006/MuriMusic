import type { AppError, Quality, Result, Track } from '@murimusic/core';

export type CollectionKind = 'album' | 'playlist' | 'track';

export interface CollectionRef {
  readonly kind: CollectionKind;
  readonly id: string;
}

export const collectionId = (ref: CollectionRef): string => `${ref.kind}:${ref.id}`;

export interface DownloadJobView {
  readonly id: string;
  readonly trackId: string;
  readonly title: string;
  readonly state: 'queued' | 'running' | 'paused' | 'failed';
  readonly error?: AppError['kind'] | undefined;
}

export interface CollectionProgressView {
  readonly downloaded: number;
  readonly total: number;
}

export interface DownloadsView {
  readonly tracks?: readonly Track[];
  readonly quality: Quality;
  readonly wifiOnly: boolean;
  readonly jobs: readonly DownloadJobView[];
  readonly usage: { readonly pinnedBytes: number; readonly cachedBytes: number };
  readonly cacheBudgetBytes: number;
  /** Progress of every collection the user asked to keep offline, by `collectionId`. */
  readonly collections: Readonly<Record<string, CollectionProgressView>>;
}

export const EMPTY_DOWNLOADS_VIEW: DownloadsView = {
  quality: 'normal',
  wifiOnly: true,
  jobs: [],
  usage: { pinnedBytes: 0, cachedBytes: 0 },
  cacheBudgetBytes: 1_000_000_000,
  collections: {},
};

export interface DownloadsPort {
  getView(): DownloadsView;
  subscribe(listener: () => void): () => void;
  download(ref: CollectionRef, tracks: readonly Track[]): Promise<Result<void, AppError>>;
  remove(ref: CollectionRef): Promise<void>;
  setQuality(quality: Quality): void;
  setWifiOnly(value: boolean): void;
  clearCache(): Promise<void>;
  pause(jobId: string): Promise<void>;
  resume(jobId: string): Promise<void>;
  retry(jobId: string): Promise<void>;
  cancel(jobId: string): Promise<void>;
}
