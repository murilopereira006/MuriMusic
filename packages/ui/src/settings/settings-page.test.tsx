import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakePreferences, FakeSession, activeView, renderWithApp } from '../testing';
import { SettingsPage } from './settings-page';

describe('SettingsPage', () => {
  it('shows the account and server', async () => {
    await renderWithApp(<SettingsPage />);
    expect(screen.getByText('ana')).toBeInTheDocument();
    expect(screen.getByText('https://music.example.test/navidrome')).toBeInTheDocument();
  });

  it('warns when the server is unreachable', async () => {
    await renderWithApp(<SettingsPage />, {
      services: { session: new FakeSession(activeView({ offline: true })) },
    });
    expect(screen.getByText('Servidor indisponível: usando dados salvos')).toBeInTheDocument();
  });

  it('asks before signing out and keeps downloads by default', async () => {
    const session = new FakeSession(activeView());
    await renderWithApp(<SettingsPage />, { services: { session } });
    await userEvent.click(screen.getByRole('button', { name: 'Sair da conta' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sair desta conta?' });
    expect(
      within(dialog).getByRole('switch', { name: 'Manter músicas baixadas neste dispositivo' }),
    ).toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sair' }));
    expect(session.logouts).toEqual([{ keepDownloads: true }]);
  });

  it('can sign out removing downloads', async () => {
    const session = new FakeSession(activeView());
    await renderWithApp(<SettingsPage />, { services: { session } });
    await userEvent.click(screen.getByRole('button', { name: 'Sair da conta' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('switch'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sair' }));
    expect(session.logouts).toEqual([{ keepDownloads: false }]);
  });

  it('does nothing when the sign out dialog is cancelled', async () => {
    const session = new FakeSession(activeView());
    await renderWithApp(<SettingsPage />, { services: { session } });
    await userEvent.click(screen.getByRole('button', { name: 'Sair da conta' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(session.logouts).toEqual([]);
  });

  it('changes theme and language through the preferences port', async () => {
    const preferences = new FakePreferences();
    await renderWithApp(<SettingsPage />, { services: { preferences } });
    await userEvent.click(screen.getByRole('radio', { name: 'Escuro' }));
    expect(preferences.getView().theme).toBe('dark');
    await userEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(preferences.getView().language).toBe('en');
  });

  it('offers French and Spanish in the language selector', async () => {
    const preferences = new FakePreferences();
    await renderWithApp(<SettingsPage />, { services: { preferences } });
    await userEvent.click(screen.getByRole('radio', { name: 'Français' }));
    expect(preferences.getView().language).toBe('fr');
    await userEvent.click(screen.getByRole('radio', { name: 'Español' }));
    expect(preferences.getView().language).toBe('es');
  });
});
