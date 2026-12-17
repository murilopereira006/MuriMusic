import { err, ok, type Album, type Artist, type Page, type Track } from '@murimusic/core';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  FakeCatalog,
  FakePlayer,
  FakeSession,
  activeView,
  album,
  renderWithApp,
  track,
} from '../testing';
import { SearchPage } from './search-page';

const page = <T,>(items: T[]): Page<T> => ({ items, nextOffset: null });
const artist = (id: string, name: string): Artist => ({ id, name });

function results(overrides: Partial<{ artists: Artist[]; albums: Album[]; songs: Track[] }> = {}) {
  return ok({
    artists: page(overrides.artists ?? []),
    albums: page(overrides.albums ?? []),
    songs: page(overrides.songs ?? []),
  });
}

async function typeQuery(text: string) {
  await userEvent.type(
    screen.getByRole('searchbox', { name: 'Buscar músicas, álbuns e artistas' }),
    text,
  );
}

describe('SearchPage', () => {
  it('shows genres and a hint before searching', async () => {
    const catalog = new FakeCatalog();
    catalog.genreList = ok([{ name: 'Rock' }, { name: 'Jazz' }]);
    await renderWithApp(<SearchPage />, { services: { catalog } });
    expect(await screen.findByRole('link', { name: 'Rock' })).toHaveAttribute(
      'href',
      '/genre/Rock',
    );
    expect(screen.getByText('Digite pelo menos 2 caracteres.')).toBeInTheDocument();
  });

  it('waits 300 ms of silence before searching and never sends one-letter queries', async () => {
    const catalog = new FakeCatalog();
    catalog.searchResult = results({ songs: [track('1', 'Alfa')] });
    await renderWithApp(<SearchPage />, { services: { catalog } });
    await typeQuery('a');
    await new Promise((r) => setTimeout(r, 400));
    expect(catalog.searchCalls).toEqual([]);
    await typeQuery('lf');
    expect(catalog.searchCalls).toEqual([]);
    await waitFor(
      () => {
        expect(catalog.searchCalls).toEqual(['alf']);
      },
      { timeout: 2000 },
    );
    expect(catalog.searchCalls).toHaveLength(1);
  });

  it('groups results into artists, albums and songs with links', async () => {
    const catalog = new FakeCatalog();
    catalog.searchResult = results({
      artists: [artist('ar1', 'Alfa Banda')],
      albums: [album('al1', 'Alfa Disco')],
      songs: [track('t1', 'Alfa Canção')],
    });
    await renderWithApp(<SearchPage />, { services: { catalog } });
    await typeQuery('alfa');
    const artists = await screen.findByRole('region', { name: 'Artistas' }, { timeout: 2000 });
    expect(within(artists).getByRole('link', { name: 'Alfa Banda' })).toHaveAttribute(
      'href',
      '/artist/ar1',
    );
    expect(
      within(screen.getByRole('region', { name: 'Álbuns' })).getByRole('link', {
        name: /Alfa Disco/,
      }),
    ).toHaveAttribute('href', '/album/al1');
    expect(
      within(screen.getByRole('region', { name: 'Músicas' })).getByText('Alfa Canção'),
    ).toBeInTheDocument();
  });

  it('plays a song from the results starting at the chosen one', async () => {
    const catalog = new FakeCatalog();
    const player = new FakePlayer();
    catalog.searchResult = results({ songs: [track('t1', 'Um'), track('t2', 'Dois')] });
    await renderWithApp(<SearchPage />, { services: { catalog, player } });
    await typeQuery('mm');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Tocar Dois' }, { timeout: 2000 }),
    );
    expect(player.played).toEqual([{ ids: ['t1', 't2'], startIndex: 1 }]);
  });

  it('explains when nothing matches', async () => {
    const catalog = new FakeCatalog();
    catalog.searchResult = results();
    await renderWithApp(<SearchPage />, { services: { catalog } });
    await typeQuery('zzz');
    expect(
      await screen.findByText('Nada encontrado para “zzz”.', {}, { timeout: 2000 }),
    ).toBeInTheDocument();
  });

  it('shows a translated error with retry', async () => {
    const catalog = new FakeCatalog();
    catalog.searchResult = err({ kind: 'server', status: 500 });
    await renderWithApp(<SearchPage />, { services: { catalog } });
    await typeQuery('abc');
    const alert = await screen.findByRole('alert', {}, { timeout: 2000 });
    expect(alert).toHaveTextContent('O servidor está com problemas');
    catalog.searchResult = results({ songs: [track('t1', 'Achei')] });
    await userEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Achei')).toBeInTheDocument();
  });

  it('searches only downloaded music while offline', async () => {
    const catalog = new FakeCatalog();
    await renderWithApp(<SearchPage />, {
      services: {
        catalog,
        session: new FakeSession(activeView({ offline: true })),
        offline: {
          downloadedAlbums: () => [],
          searchTracks: (q) => (q === 'baix' ? [track('t9', 'Baixada local')] : []),
        },
      },
    });
    expect(
      screen.getByText('Sem conexão: buscando apenas nas músicas baixadas.'),
    ).toBeInTheDocument();
    await typeQuery('baix');
    expect(await screen.findByText('Baixada local', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(catalog.searchCalls).toEqual([]);
  });
});

it('clears a search and returns focus to the field', async () => {
  await renderWithApp(<SearchPage />);
  const input = screen.getByRole('searchbox');
  await userEvent.type(input, 'Aurora');
  await userEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
  expect(input).toHaveValue('');
  expect(input).toHaveFocus();
});
