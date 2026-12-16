import '@murimusic/ui/tokens.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter } from 'react-router';
import { App } from './App';
import { bootstrap, detectPlatform } from './composition/bootstrap';
import { appRoutes } from './routes';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Root container #root not found');
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
void bootstrap({
  platform: detectPlatform('__TAURI_INTERNALS__' in window),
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
