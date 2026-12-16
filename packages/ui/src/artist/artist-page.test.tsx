import { ok, type Album } from '@murimusic/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeCatalog, FakePlayer, artistOf, renderWithApp, track } from '../testing';
import { ArtistPage } from './artist-page';

const album = (id: string, name: string, year?: number): Album => ({
  id,
  name,
  artist: 'Ana',
  ...(year === undefined ? {} : { year }),
});

async function setup(catalog: FakeCatalog, player = new FakePlayer()) {
  await renderWithApp(
    <Routes>
      <Route path="/artist/:id" element={<ArtistPage />} />
    </Routes>,
    { services: { catalog, player }, route: '/artist/ar1' },
  );
  return player;
}

function seed(): FakeCatalog {
  const catalog = new FakeCatalog();
  catalog.artistResult = ok({
    artist: artistOf('ar1', 'Ana Banda'),
    albums: [album('b', 'Beta', 2001), album('a', 'Alfa', 2010), album('c', 'Gama')],
  });
  return catalog;
}

const titles = () =>
  screen.getAllByRole('link', { name: /Alfa|Beta|Gama/ }).map((l) => l.textContent);

describe('ArtistPage', () => {
  it('lists the discography newest first, with undated albums last', async () => {
    await setup(seed());
    expect(await screen.findByRole('heading', { name: 'Ana Banda' })).toBeInTheDocument();
    expect(titles().map((t) => t.replace(/Ana$/, ''))).toEqual(['Alfa', 'Beta', 'Gama']);
  });

  it('sorts by name when asked', async () => {
    await setup(seed());
    await userEvent.click(await screen.findByRole('radio', { name: 'Nome' }));
    expect(titles().map((t) => t.replace(/Ana$/, ''))).toEqual(['Alfa', 'Beta', 'Gama']);
    await userEvent.click(screen.getByRole('radio', { name: 'Ano (mais recente)' }));
    expect(screen.getAllByRole('link', { name: /Alfa|Beta|Gama/ })[0]).toHaveAccessibleName(/Alfa/);
  });

  it('plays the popular songs', async () => {
    const catalog = seed();
    catalog.topSongsResult = ok([track('t1', 'Hit 1'), track('t2', 'Hit 2')]);
    const player = await setup(catalog);
    const section = await screen.findByRole('region', { name: 'Mais populares' });
    await userEvent.click(within(section).getByRole('button', { name: 'Tocar Hit 2' }));
    expect(player.played).toEqual([{ ids: ['t1', 't2'], startIndex: 1 }]);
  });

  it('hides the popular section when the server has no suggestions', async () => {
    await setup(seed());
    await screen.findByRole('heading', { name: 'Ana Banda' });
    expect(screen.queryByRole('region', { name: 'Mais populares' })).toBeNull();
  });

  it('shows the biography as plain text and similar artists as links', async () => {
    const catalog = seed();
    catalog.artistInfoResult = ok({
      biography: 'Uma banda de samba.',
      similarArtists: [artistOf('ar2', 'Bia Banda')],
    });
    await setup(catalog);
    expect(await screen.findByText('Uma banda de samba.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bia Banda' })).toHaveAttribute('href', '/artist/ar2');
  });

  it('shows an error for an unknown artist', async () => {
    await setup(new FakeCatalog());
    expect(await screen.findByRole('alert')).toHaveTextContent('Conteúdo não encontrado.');
  });
});
