import { ok, type Track } from '@murimusic/core';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeCatalog, FakePlayer, renderWithApp, track } from '../testing';
import { GenrePage } from './genre-page';

const songs = (start: number, n: number): Track[] =>
  Array.from({ length: n }, (_, i) => track(`s${String(start + i)}`, `Faixa ${String(start + i)}`));

async function setup(catalog: FakeCatalog, player = new FakePlayer()) {
  await renderWithApp(
    <Routes>
      <Route path="/genre/:name" element={<GenrePage />} />
    </Routes>,
    { services: { catalog, player }, route: '/genre/Bossa%20Nova' },
  );
  return player;
}

describe('GenrePage', () => {
  it('lists songs of the decoded genre and paginates', async () => {
    const catalog = new FakeCatalog();
    catalog.genrePages = [
      ok({ items: songs(0, 2), nextOffset: 2 }),
      ok({ items: songs(2, 1), nextOffset: null }),
    ];
    await setup(catalog);
    expect(
      await screen.findByRole('heading', { name: 'Músicas do gênero Bossa Nova' }),
    ).toBeInTheDocument();
    expect(await screen.findAllByRole('button', { name: /Tocar Faixa/ })).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findAllByRole('button', { name: /Tocar Faixa/ })).toHaveLength(3);
    expect(catalog.genreCalls).toEqual([
      { genre: 'Bossa Nova', offset: 0 },
      { genre: 'Bossa Nova', offset: 2 },
    ]);
  });

  it('plays from the chosen song', async () => {
    const catalog = new FakeCatalog();
    catalog.genrePages = [ok({ items: songs(0, 3), nextOffset: null })];
    const player = await setup(catalog);
    await userEvent.click(await screen.findByRole('button', { name: 'Tocar Faixa 1' }));
    expect(player.played).toEqual([{ ids: ['s0', 's1', 's2'], startIndex: 1 }]);
  });
});
