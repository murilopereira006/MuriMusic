import { createI18n } from '@murimusic/i18n';
import {
  FakeCatalog,
  FakeDownloads,
  FakeFavorites,
  FakePlaylists,
  FakePlayer,
  FakePreferences,
  FakeShare,
  FakeSync,
  FakeSystemShare,
  FakeSession,
  activeView,
} from '@murimusic/ui/testing';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { appRoutes } from './routes';

async function renderApp(session = new FakeSession(activeView()), path = '/') {
  const i18n = await createI18n('pt-BR');
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <App
      i18n={i18n}
      router={router}
      services={{
        session,
        preferences: new FakePreferences(),
        catalog: new FakeCatalog(),
        offline: { downloadedAlbums: () => [], searchTracks: () => [] },
        player: new FakePlayer(),
        downloads: new FakeDownloads(),
        playlists: new FakePlaylists(),
        favorites: new FakeFavorites(),
        sync: new FakeSync(),
        share: new FakeShare(),
        system: new FakeSystemShare(),
      }}
    />,
  );
  return session;
}

describe('App', () => {
  it('shows onboarding while signed out', async () => {
    await renderApp(new FakeSession());
    expect(
      await screen.findByRole('heading', { name: 'Conectar ao Navidrome' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('renders the shell for an active session and navigates to every destination', async () => {
    await renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Início' })).toBeInTheDocument();
    const destinations = [
      ['Buscar', 'Buscar'],
      ['Biblioteca', 'Sua biblioteca'],
      ['Configurações', 'Configurações'],
    ] as const;
    for (const [link, heading] of destinations) {
      await userEvent.click(await screen.findByRole('link', { name: link }));
      expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    }
  });

  it('returns to onboarding after signing out from settings', async () => {
    await renderApp(new FakeSession(activeView()), '/settings');
    await userEvent.click(await screen.findByRole('button', { name: 'Sair da conta' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    expect(
      await screen.findByRole('heading', { name: 'Conectar ao Navidrome' }),
    ).toBeInTheDocument();
  });
});
