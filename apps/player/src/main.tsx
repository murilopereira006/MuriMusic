import '@murimusic/ui/tokens.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter } from 'react-router';
import type { NativeBridge } from '@murimusic/audio';
import type { PlaybackState } from '@murimusic/core';
import { App } from './App';
import { bootstrap, detectPlatform } from './composition/bootstrap';
import { appRoutes } from './routes';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Root container #root not found');
}

/** Tauri commands and state events for the native audio engine (desktop only). */
async function tauriAudioBridge(): Promise<NativeBridge | undefined> {
  if (!('__TAURI_INTERNALS__' in window)) return undefined;
  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ]);
  return {
    invoke: <T,>(command: string, args?: Record<string, unknown>) => invoke<T>(command, args),
    listen: (handler) =>
      listen<PlaybackState>('audio://state', (event) => {
        handler(event.payload);
      }),
  };
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const tauriAudio = await tauriAudioBridge();
void bootstrap({
  platform: detectPlatform('__TAURI_INTERNALS__' in window),
  ...(tauriAudio === undefined ? {} : { tauriAudio }),
  storage: localStorage,
  languages: navigator.languages,
  prefersDark: () => darkQuery.matches,
  root: document.documentElement,
}).then(({ services, i18n }) => {
  createRoot(container).render(
    <StrictMode>
      <App i18n={i18n} services={services} router={createHashRouter(appRoutes)} />
    </StrictMode>,
  );
});
