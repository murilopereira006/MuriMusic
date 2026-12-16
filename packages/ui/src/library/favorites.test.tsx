import { err, ok } from '@murimusic/core';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeFavorites, album, artistOf, renderWithApp, track } from '../testing';
import { FavoriteButton } from './favorite-button';
import { FavoritesPage } from './favorites-page';

describe('FavoriteButton', () => {
  it('shows the current state and toggles with optimistic update', async () => {
    const favorites = new FakeFavorites();
    favorites.starredResult = ok({ songs: [track('t1', 'Alfa')], albums: [], artists: [] });
    await renderWithApp(
      <>
        <FavoriteButton target="track" id="t1" title="Alfa" />
        <FavoriteButton target="track" id="t2" title="Beta" />
      </>,
      { services: { favorites } },
    );
    const alfa = await screen.findByRole('button', { name: 'Remover Alfa dos favoritos' });
    expect(alfa).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Favoritar Beta' }));
    expect(
      await screen.findByRole('button', { name: 'Remover Beta dos favoritos' }),
    ).toBeInTheDocument();
    expect(favorites.sets).toEqual([{ target: 'track', id: 't2', starred: true }]);
  });

  it('rolls back and reports when the server refuses', async () => {
    const favorites = new FakeFavorites();
    favorites.setResult = err({ kind: 'server', status: 500 });
    await renderWithApp(<FavoriteButton target="album" id="a1" title="Disco" />, {
      services: { favorites },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Favoritar Disco' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível atualizar o favorito.',
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Favoritar Disco' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });
  });
});

describe('FavoritesPage', () => {
  it('lists favorite songs, albums and artists', async () => {
    const favorites = new FakeFavorites();
    favorites.starredResult = ok({
      songs: [track('t1', 'Alfa')],
      albums: [album('al1', 'Disco Fav')],
      artists: [artistOf('ar1', 'Ana Banda')],
    });
    await renderWithApp(<FavoritesPage />, { services: { favorites } });
    expect(await screen.findByRole('button', { name: 'Tocar Alfa' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Disco Fav/ })).toHaveAttribute('href', '/album/al1');
    expect(screen.getByRole('link', { name: 'Ana Banda' })).toHaveAttribute('href', '/artist/ar1');
  });

  it('shows an empty state', async () => {
    await renderWithApp(<FavoritesPage />);
    expect(await screen.findByText('Você ainda não favoritou nada.')).toBeInTheDocument();
  });

  it('shows a translated error', async () => {
    const favorites = new FakeFavorites();
    favorites.starredResult = err({ kind: 'network' });
    await renderWithApp(<FavoritesPage />, { services: { favorites } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível conectar');
  });
});
