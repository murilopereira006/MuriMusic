import { err, ok, type AppError, type AudioSource, type Result, type Track } from '@murimusic/core';

export interface LocalMedia {
  readonly kind: 'download' | 'cache';
  readonly uri: string;
}

/** Port: finds a complete, validated local artifact (never a `.part`). */
export interface LocalMediaIndex {
  lookup(trackId: string): Promise<LocalMedia | null>;
}

export type SourceOrigin = 'download' | 'cache' | 'stream';

export interface ResolvedSource {
  readonly source: AudioSource;
  readonly origin: SourceOrigin;
}

export interface SourceResolverOptions {
  readonly local: LocalMediaIndex;
  /** Builds an ephemeral authenticated URL; it lives in memory only. */
  readonly streamUrl: (trackId: string) => string;
  readonly online: () => boolean;
}

/** Order: complete download → complete cache → stream → clear error (never a silent skip). */
export class SourceResolver {
  constructor(private readonly options: SourceResolverOptions) {}

  async resolve(track: Track): Promise<Result<ResolvedSource, AppError>> {
    const local = await this.options.local.lookup(track.id);
    if (local !== null) return ok({ source: { kind: 'file', uri: local.uri }, origin: local.kind });
    if (!this.options.online()) return err({ kind: 'network' });
    return ok({
      source: { kind: 'remote', uri: this.options.streamUrl(track.id) },
      origin: 'stream',
    });
  }
}

export type FallbackPlan =
  | { readonly action: 'switch_to_local'; readonly uri: string; readonly positionMs: number }
  | { readonly action: 'pause_with_error'; readonly positionMs: number };

/** After a failure: continue from a local file at the same offset, otherwise pause (no double playback). */
export function planFallback(input: {
  readonly origin: SourceOrigin;
  readonly positionMs: number;
  readonly local: LocalMedia | null;
}): FallbackPlan {
  if (input.origin === 'stream' && input.local !== null) {
    return { action: 'switch_to_local', uri: input.local.uri, positionMs: input.positionMs };
  }
  return { action: 'pause_with_error', positionMs: input.positionMs };
}
