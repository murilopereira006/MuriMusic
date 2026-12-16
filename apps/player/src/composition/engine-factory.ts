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
 * The simulated engine exists only for the browser harness. On Tauri the native engine is used as
 * soon as its bridge is wired. Capacitor engines (Android/iOS) are not wired yet, so they fall back
 * to the harness engine and the app does not play real audio there.
 */
export function createAudioEngine(options: EngineOptions): AudioEngine {
  if (options.platform === 'tauri' && options.bridge !== undefined) {
    return new NativeAudioEngine(options.bridge, createSourceResolver(options.resolver));
  }
  return new MachineAudioEngine();
}
