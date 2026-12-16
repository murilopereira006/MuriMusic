import type { NativeBridge } from '@murimusic/audio';
import type { PlaybackState } from '@murimusic/core';

/** Narrow view of the `MuriAudio` Capacitor plugin (see android/.../MuriAudioPlugin.kt). */
export interface MuriAudioPlugin {
  call(method: string, args?: Record<string, unknown>): Promise<PlaybackState>;
  addStateListener(handler: (state: PlaybackState) => void): Promise<{ remove(): Promise<void> }>;
}

const PREFIX = 'audio_';

/** `audio_set_repeat` -> `setRepeat`. */
function methodName(command: string): string {
  return command
    .slice(PREFIX.length)
    .replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

/** Lets `NativeAudioEngine` talk to the Android/iOS plugin with the same command names as desktop. */
export function capacitorAudioBridge(plugin: MuriAudioPlugin): NativeBridge {
  return {
    invoke: async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
      if (!command.startsWith(PREFIX)) throw new Error(`unsupported command: ${command}`);
      return (await plugin.call(methodName(command), args)) as T;
    },
    listen: async (handler) => {
      const handle = await plugin.addStateListener(handler);
      return () => {
        void handle.remove();
      };
    },
  };
}
