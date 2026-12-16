import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeSession, FakeSync, activeView, renderWithApp } from '../testing';
import type { SyncView } from './ports';
import { SyncPage } from './sync-page';
import { SyncStatus } from './sync-status';

const view = (over: Partial<SyncView> = {}): SyncView => ({
  running: false,
  halted: null,
  ops: [
    { id: 'o1', kind: 'favorite', state: 'pending', target: 'Alfa', starred: true },
    { id: 'o2', kind: 'favorite', state: 'uncertain', target: 'Beta', starred: false },
    { id: 'o3', kind: 'scrobble', state: 'failed', target: 'Gama', error: 'not_found' },
    { id: 'o4', kind: 'playlist', state: 'conflict', target: 'Treino' },
  ],
  ...over,
});

describe('SyncStatus', () => {
  it('stays hidden when online and in sync', async () => {
    await renderWithApp(<SyncStatus />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('announces offline mode', async () => {
    await renderWithApp(<SyncStatus />, {
      services: { session: new FakeSession(activeView({ offline: true })) },
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sem conexão. Você vê apenas o que está baixado',
    );
  });

  it('shows the pending count with a link and updates live', async () => {
    const sync = new FakeSync();
    await renderWithApp(<SyncStatus />, { services: { sync } });
    act(() => {
      sync.set(view());
    });
    expect(screen.getByRole('status')).toHaveTextContent('4 alterações aguardando sincronização.');
    expect(screen.getByRole('link', { name: 'Ver detalhes' })).toHaveAttribute('href', '/sync');
    act(() => {
      sync.set(view({ ops: [view().ops[0] as never] }));
    });
    expect(screen.getByRole('status')).toHaveTextContent('1 alteração aguardando sincronização.');
  });

  it('is not shown for a signed out session', async () => {
    await renderWithApp(<SyncStatus />, {
      services: { session: new FakeSession({ status: 'signed_out' }), sync: new FakeSync(view()) },
    });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('SyncPage', () => {
  it('shows an empty state', async () => {
    await renderWithApp(<SyncPage />);
    expect(screen.getByText('Tudo sincronizado.')).toBeInTheDocument();
  });

  it('describes each operation with its state', async () => {
    await renderWithApp(<SyncPage />, { services: { sync: new FakeSync(view()) } });
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(within(items[0] as HTMLElement).getByText('Favoritar Alfa')).toBeInTheDocument();
    expect(within(items[0] as HTMLElement).getByText('Aguardando')).toBeInTheDocument();
    expect(
      within(items[1] as HTMLElement).getByText('Remover favorito de Beta'),
    ).toBeInTheDocument();
    expect(within(items[1] as HTMLElement).getByText('Resultado incerto')).toBeInTheDocument();
    expect(within(items[3] as HTMLElement).getByText('Conflito')).toBeInTheDocument();
  });

  it('explains uncertain results and does not offer a blind retry for them', async () => {
    await renderWithApp(<SyncPage />, { services: { sync: new FakeSync(view()) } });
    expect(screen.getByText(/não será reenviada automaticamente/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Tentar novamente Remover favorito de Beta/ }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Descartar Remover favorito de Beta' }),
    ).toBeInTheDocument();
  });

  it('retries failed items and discards any item', async () => {
    const sync = new FakeSync(view());
    await renderWithApp(<SyncPage />, { services: { sync } });
    await userEvent.click(
      screen.getByRole('button', { name: 'Tentar novamente Registrar reprodução de Gama' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Descartar Favoritar Alfa' }));
    expect(sync.calls).toEqual(['retry:o3', 'discard:o1']);
  });

  it('points conflicts to the playlist', async () => {
    await renderWithApp(<SyncPage />, { services: { sync: new FakeSync(view()) } });
    expect(
      screen.getByText('Abra a playlist para escolher qual versão manter.'),
    ).toBeInTheDocument();
  });

  it('syncs now, shows progress and the stop reason', async () => {
    const sync = new FakeSync(view({ halted: 'unavailable' }));
    await renderWithApp(<SyncPage />, { services: { sync } });
    expect(
      screen.getByText('Servidor indisponível. Tentaremos de novo quando a conexão voltar.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sincronizar agora' }));
    expect(sync.calls).toEqual(['syncNow']);
    act(() => {
      sync.set(view({ running: true }));
    });
    expect(screen.getByRole('button', { name: 'Sincronizando…' })).toBeDisabled();
  });

  it('asks to sign in again when authentication is required', async () => {
    await renderWithApp(<SyncPage />, {
      services: { sync: new FakeSync(view({ halted: 'reauth_required' })) },
    });
    expect(screen.getByText('Entre novamente para sincronizar.')).toBeInTheDocument();
  });
});
