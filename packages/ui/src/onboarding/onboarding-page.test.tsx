import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeSession, failure, renderWithApp } from '../testing';
import { OnboardingPage } from './onboarding-page';

async function setup(session = new FakeSession()) {
  await renderWithApp(<OnboardingPage />, { services: { session } });
  return session;
}

async function fillPassword(url = 'https://music.example.test/navidrome') {
  await userEvent.type(screen.getByLabelText('Endereço do servidor'), url);
  await userEvent.type(screen.getByLabelText('Usuário'), 'ana');
  await userEvent.type(screen.getByLabelText('Senha'), 'segredo');
}

describe('OnboardingPage', () => {
  it('requires the server and credentials before calling the session', async () => {
    const session = await setup();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(session.logins).toHaveLength(0);
    expect(screen.getByLabelText('Endereço do servidor')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText('Campo obrigatório').length).toBeGreaterThanOrEqual(3);
  });

  it('submits trimmed values with the chosen method', async () => {
    const session = await setup();
    await fillPassword('  https://music.example.test/navidrome  ');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => {
      expect(session.logins).toEqual([
        {
          serverUrl: 'https://music.example.test/navidrome',
          auth: { kind: 'password', username: 'ana', password: 'segredo' },
          allowInsecureHttp: false,
        },
      ]);
    });
  });

  it('switches to API key entry and hides the username and password fields', async () => {
    const session = await setup();
    await userEvent.click(screen.getByRole('radio', { name: 'Chave de API' }));
    expect(screen.queryByLabelText('Usuário')).toBeNull();
    await userEvent.type(screen.getByLabelText('Endereço do servidor'), 'https://s.test');
    await userEvent.type(screen.getByLabelText('Sua chave de API'), 'k-123');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => {
      expect(session.logins[0]?.auth).toEqual({ kind: 'apiKey', apiKey: 'k-123' });
    });
  });

  it('masks the password and the API key', async () => {
    await setup();
    expect(screen.getByLabelText('Senha')).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('radio', { name: 'Chave de API' }));
    expect(screen.getByLabelText('Sua chave de API')).toHaveAttribute('type', 'password');
  });

  it('shows a translated error and never echoes secrets, keeping the typed values', async () => {
    const session = new FakeSession();
    session.loginResult = failure({ kind: 'auth', code: 40 });
    await setup(session);
    await fillPassword();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Usuário, senha ou chave de API incorretos.',
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('segredo');
    expect(screen.getByLabelText('Usuário')).toHaveValue('ana');
  });

  it('maps URL validation errors to a field message and offers HTTP consent only on http addresses', async () => {
    const session = new FakeSession();
    session.loginResult = failure({ kind: 'invalid_input', field: 'baseUrl.insecure' });
    await setup(session);
    expect(screen.queryByRole('checkbox')).toBeNull();
    await fillPassword('http://192.168.0.5:4533');
    const consent = screen.getByRole('checkbox', { name: /HTTP/ });
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Conexões HTTP só são permitidas');
    await userEvent.click(consent);
    session.loginResult = { ok: true, value: undefined };
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => {
      expect(session.logins.at(-1)?.allowInsecureHttp).toBe(true);
    });
  });

  it('disables the form while connecting to prevent double submits', async () => {
    const session = new FakeSession();
    let release: () => void = () => undefined;
    session.loginResult = new Promise((resolve) => {
      release = () => {
        resolve({ ok: true, value: undefined });
      };
    });
    await setup(session);
    await fillPassword();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    const busy = await screen.findByRole('button', { name: 'Conectando…' });
    expect(busy).toBeDisabled();
    release();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Conectando…' })).toBeNull();
    });
    expect(session.logins).toHaveLength(1);
  });

  it('explains an expired session and prefills the known server and user', async () => {
    await renderWithApp(
      <OnboardingPage reauth={{ serverUrl: 'https://s.test', username: 'ana' }} />,
    );
    expect(screen.getByRole('heading', { name: 'Sessão expirada' })).toBeInTheDocument();
    expect(screen.getByLabelText('Endereço do servidor')).toHaveValue('https://s.test');
    expect(screen.getByLabelText('Usuário')).toHaveValue('ana');
  });
});

it('can reveal and mask the password', async () => {
  await setup();
  await userEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
  expect(screen.getByLabelText('Senha')).toHaveAttribute('type', 'text');
  await userEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }));
  expect(screen.getByLabelText('Senha')).toHaveAttribute('type', 'password');
});
