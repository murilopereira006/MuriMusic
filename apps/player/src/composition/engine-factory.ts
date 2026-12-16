import {
  NativeAudioEngine,
  SourceResolver,
  type AudioEngine,
  type LocalMediaIndex,
  type NativeBridge,
  type ResolveSources,
} from '@murimusic/audio';
import { MachineAudioEngine } from '@murimusic/audio/testing';

export interface SourceDeps {
  /** Builds an ephemeral authenticated URL; it lives in memory only. */
  readonly streamUrl: (trackId: string) => string;
  readonly online: () => boolean;
  readonly local?: LocalMediaIndex;
}

/** Resolves every entry: complete local file first, then streaming; otherwise throws instead of skipping. */
export function createSourceResolver(deps: SourceDeps): ResolveSources {
  const resolver = new SourceResolver({
    local: deps.local ?? { lookup: () => Promise.resolve(null) },
    streamUrl: deps.streamUrl,
    online: deps.online,
  });
  return async (entries) => {
    const sources: Record<string, string> = {};
    for (const entry of entries) {
      const resolved = await resolver.resolve(entry.track);
      if (!resolved.ok) throw new Error(resolved.error.kind);
      sources[entry.entryId] = resolved.value.source.uri;
    }
    return sources;
  };
}

export interface EngineOptions {
  readonly platform: 'web' | 'tauri' | 'capacitor';
  readonly bridge?: NativeBridge;
  readonly resolver: SourceDeps;
}

/**
 * The simulated engine exists only for the browser harness. On Tauri and Capacitor the native engine is
 * used as soon as its bridge is wired; without a bridge the harness engine is the fallback, so a
 * half-wired native engine is never composed.
 */
export function createAudioEngine(options: EngineOptions): AudioEngine {
  if (options.platform !== 'web' && options.bridge !== undefined) {
    return new NativeAudioEngine(options.bridge, createSourceResolver(options.resolver));
  }
  return new MachineAudioEngine();
}
