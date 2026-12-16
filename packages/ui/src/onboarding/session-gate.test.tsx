import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeSession, activeView, renderWithApp } from '../testing';
import { SessionGate } from './session-gate';

const page = <p>conteúdo protegido</p>;

describe('SessionGate', () => {
  it('shows onboarding instead of the app while signed out', async () => {
    await renderWithApp(<SessionGate>{page}</SessionGate>, {
      services: { session: new FakeSession({ status: 'signed_out' }) },
    });
    expect(screen.getByRole('heading', { name: 'Conectar ao Navidrome' })).toBeInTheDocument();
    expect(screen.queryByText('conteúdo protegido')).toBeNull();
  });

  it('asks to sign in again, prefilled, when credentials expired', async () => {
    await renderWithApp(<SessionGate>{page}</SessionGate>, {
      services: {
        session: new FakeSession({
          status: 'reauth_required',
          username: 'ana',
          serverUrl: 'https://s.test',
        }),
      },
    });
    expect(screen.getByRole('heading', { name: 'Sessão expirada' })).toBeInTheDocument();
    expect(screen.getByLabelText('Usuário')).toHaveValue('ana');
  });

  it('renders the app for an active session, even when the server is offline', async () => {
    await renderWithApp(<SessionGate>{page}</SessionGate>, {
      services: { session: new FakeSession(activeView({ offline: true })) },
    });
    expect(screen.getByText('conteúdo protegido')).toBeInTheDocument();
  });
});
