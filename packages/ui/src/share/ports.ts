import type { AppError, Result } from '@murimusic/core';

export interface CreatedShare {
  /** Link issued by the server. It carries none of this app's credentials. */
  readonly url: string;
  readonly expiresAtMs?: number | undefined;
}

export interface SharePort {
  create(request: {
    readonly ids: readonly string[];
    readonly description?: string;
    readonly expiresAtMs: number;
  }): Promise<Result<CreatedShare, AppError>>;
}

/** What the operating system offers for text and links. */
export interface SystemSharePort {
  /** Native share sheet (mobile). */
  readonly canShare: boolean;
  share(url: string, title: string): Promise<void>;
  /** Resolves to false when the clipboard is unavailable or refused. */
  copy(text: string): Promise<boolean>;
}
