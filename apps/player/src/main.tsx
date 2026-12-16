import '@murimusic/ui/tokens.css';
import { createI18n, detectLanguage } from '@murimusic/i18n';
import { applyTheme } from '@murimusic/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter } from 'react-router';
import { App } from './App';
import { appRoutes } from './routes';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Root container #root not found');
}
const language = detectLanguage(navigator.languages);
document.documentElement.lang = language;
applyTheme(document.documentElement, 'system', matchMedia('(prefers-color-scheme: dark)').matches);

void createI18n(language).then((i18n) => {
  createRoot(container).render(
    <StrictMode>
      <App i18n={i18n} router={createHashRouter(appRoutes)} />
    </StrictMode>,
  );
});
