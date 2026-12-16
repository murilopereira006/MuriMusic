import { err, ok } from '@murimusic/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeSession, FakeShare, FakeSystemShare, activeView, renderWithApp } from '../testing';
import { ShareDialog } from './share-dialog';

const DAY = 24 * 60 * 60 * 1000;

async function open(services: Parameters<typeof renderWithApp>[1] = {}) {
  await renderWithApp(<ShareDialog ids={['al1']} title="Disco Um" />, services);
  await userEvent.click(screen.getByRole('button', { name: 'Compartilhar' }));
  return screen.getByRole('dialog');
}

describe('ShareDialog', () => {
  it('defaults to 7 days, shows a public link warning and creates nothing until confirmed', async () => {
    const share = new FakeShare();
    const dialog = await open({ services: { share } });
    expect(within(dialog).getByRole('radio', { name: '7 dias (recomendado)' })).toBeChecked();
    expect(within(dialog).getByText(/O link é público/)).toBeInTheDocument();
    expect(share.requests).toEqual([]);
  });

  it('creates the link with the chosen expiry and shows it', async () => {
    const share = new FakeShare();
    const dialog = await open({ services: { share } });
    await userEvent.click(within(dialog).getByRole('radio', { name: '30 dias' }));
    const before = Date.now();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar link' }));
    const [request] = share.requests;
    expect(request?.ids).toEqual(['al1']);
    expect(request?.description).toBe('Disco Um');
    expect((request?.expiresAtMs ?? 0) - before).toBeGreaterThanOrEqual(30 * DAY - 1000);
    expect((request?.expiresAtMs ?? 0) - before).toBeLessThan(30 * DAY + 5000);
    const field = await within(dialog).findByLabelText('Link de compartilhamento');
    expect(field).toHaveValue('https://music.example.test/share/abc');
    expect(within(dialog).getByText(/Link criado/)).toBeInTheDocument();
  });

  it('copies the link and confirms', async () => {
    const system = new FakeSystemShare();
    const dialog = await open({ services: { system } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar link' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Copiar link' }));
    expect(system.copied).toEqual(['https://music.example.test/share/abc']);
    expect(await within(dialog).findByText('Link copiado.')).toBeInTheDocument();
  });

  it('explains a clipboard failure', async () => {
    const system = new FakeSystemShare();
    system.copyOk = false;
    const dialog = await open({ services: { system } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar link' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Copiar link' }));
    expect(await within(dialog).findByText(/Não foi possível copiar/)).toBeInTheDocument();
  });

  it('offers the native share sheet only where it exists', async () => {
    const system = new FakeSystemShare();
    system.canShare = true;
    const dialog = await open({ services: { system } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar link' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Compartilhar com…' }));
    expect(system.shared).toEqual([
      { url: 'https://music.example.test/share/abc', title: 'Disco Um' },
    ]);
  });

  it('hides the native share button on desktop', async () => {
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar link' }));
    await within(dialog).findByRole('button', { name: 'Copiar link' });
    expect(within(dialog).queryByRole('button', { name: 'Compartilhar com…' })).toBeNull();
  });

  it('shows a permission error from the server', async () => {
    const share = new FakeShare();
    share.result = err({ kind: 'permission' });
    const dialog = await open({ services: { share } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar link' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Sua conta não tem permissão',
    );
  });

  it('is disabled when the account has no share permission', async () => {
    await renderWithApp(<ShareDialog ids={['al1']} title="Disco Um" />, {
      services: {
        session: new FakeSession(activeView({ permissions: { download: true, share: false } })),
      },
    });
    expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeDisabled();
    expect(
      screen.getByText('Sua conta não pode criar links de compartilhamento neste servidor.'),
    ).toBeInTheDocument();
  });

  it('shows the real expiry returned by the server', async () => {
    const share = new FakeShare();
    share.result = ok({
      url: 'https://music.example.test/share/x',
      expiresAtMs: Date.UTC(2030, 0, 15),
    });
    const dialog = await open({ services: { share } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar link' }));
    expect(await within(dialog).findByText(/Expira em .*2030/)).toBeInTheDocument();
  });
});
