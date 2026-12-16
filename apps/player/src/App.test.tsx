import { createI18n } from '@murimusic/i18n';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { appRoutes } from './routes';

async function renderApp(path = '/') {
  const i18n = await createI18n('pt-BR');
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  return render(<App i18n={i18n} router={router} />);
}

describe('App', () => {
  it('renders the home page inside the shell', async () => {
    await renderApp();
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeInTheDocument();
  });

  it('navigates to every main destination', async () => {
    await renderApp();
    for (const name of ['Buscar', 'Biblioteca', 'Configurações']) {
      await userEvent.click(await screen.findByRole('link', { name }));
      expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
    }
  });
});
