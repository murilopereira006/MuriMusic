import { ok, err } from '@murimusic/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeCatalog, FakePlayer, FakePlaylists, renderWithApp, track } from '../testing';
import { TrackActions } from './track-actions';

const t1 = track('t1', 'Alfa');

async function open(services: Parameters<typeof renderWithApp>[1] = {}) {
  await renderWithApp(<TrackActions track={t1} />, services);
  await userEvent.click(screen.getByRole('button', { name: 'Mais ações para Alfa' }));
  return screen.getByRole('dialog');
}

describe('TrackActions', () => {
  it('adds to the end of the queue and plays next', async () => {
    const player = new FakePlayer();
    const dialog = await open({ services: { player } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Adicionar à fila' }));
    expect(await screen.findByText('Adicionada à fila.')).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Tocar em seguida' }),
    );
    expect(player.calls).toEqual(['addToEnd:t1', 'playNext:t1']);
  });

  it('starts a radio from similar songs, beginning with the seed track', async () => {
    const catalog = new FakeCatalog();
    catalog.similarResult = ok([track('s1', 'Parecida 1'), track('s2', 'Parecida 2')]);
    const player = new FakePlayer();
    const dialog = await open({ services: { catalog, player } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Iniciar rádio' }));
    expect(catalog.similarCalls).toEqual(['t1']);
    expect(player.played).toEqual([{ ids: ['t1', 's1', 's2'], startIndex: 0 }]);
  });

  it('says so when the server has no suggestions and plays nothing', async () => {
    const player = new FakePlayer();
    const dialog = await open({ services: { player } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Iniciar rádio' }));
    expect(
      await screen.findByText('O servidor não tem sugestões para esta música.'),
    ).toBeInTheDocument();
    expect(player.played).toEqual([]);
  });

  it('shows a translated error when similar songs fail', async () => {
    const catalog = new FakeCatalog();
    catalog.similarResult = err({ kind: 'network' });
    const dialog = await open({ services: { catalog } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Iniciar rádio' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível conectar');
  });

  it('adds the track to a chosen playlist', async () => {
    const playlists = new FakePlaylists();
    playlists.lists = ok([
      { id: 'p1', name: 'Treino', owner: 'ana' },
      { id: 'p2', name: 'Deles', owner: 'bia', readonly: true },
    ]);
    const dialog = await open({ services: { playlists } });
    expect(within(dialog).queryByRole('button', { name: 'Deles' })).toBeNull();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Treino' }));
    expect(playlists.calls).toEqual(['add:p1:t1']);
    expect(await screen.findByText('Adicionada a Treino.')).toBeInTheDocument();
  });
});
