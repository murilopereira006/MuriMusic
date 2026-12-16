import { ok, type Album } from '@murimusic/core';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeCatalog, album, renderWithApp } from '../testing';
import { AlbumListPage } from './album-list-page';

const page = (start: number, n: number): Album[] =>
  Array.from({ length: n }, (_, i) => album(`a${String(start + i)}`, `Álbum ${String(start + i)}`));

async function setup(catalog: FakeCatalog, kind = 'newest') {
  await renderWithApp(
    <Routes>
      <Route path="/albums/:kind" element={<AlbumListPage />} />
    </Routes>,
    { services: { catalog }, route: `/albums/${kind}` },
  );
}

describe('AlbumListPage', () => {
  it('loads pages on demand until the server has no more', async () => {
    const catalog = new FakeCatalog();
    catalog.pages = [
      ok({ items: page(0, 2), nextOffset: 2 }),
      ok({ items: page(2, 1), nextOffset: null }),
    ];
    await setup(catalog);
    expect(await screen.findAllByRole('link', { name: /Álbum/ })).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findAllByRole('link', { name: /Álbum/ })).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
    expect(catalog.albumListCalls.map((c) => c.offset)).toEqual([0, 2]);
  });

  it('titles the page by section and rejects unknown sections', async () => {
    const catalog = new FakeCatalog();
    catalog.pages = [ok({ items: page(0, 1), nextOffset: null })];
    await setup(catalog, 'frequent');
    expect(await screen.findByRole('heading', { name: 'Mais tocados' })).toBeInTheDocument();
  });

  it('shows a not found message for an unknown section', async () => {
    await setup(new FakeCatalog(), 'bogus');
    expect(await screen.findByText('Conteúdo não encontrado.')).toBeInTheDocument();
  });
});
