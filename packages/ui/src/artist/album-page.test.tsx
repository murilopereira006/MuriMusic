import { err, ok, type Album, type Track } from '@murimusic/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import {
  FakeCatalog,
  FakeDownloads,
  FakePlayer,
  FakeSession,
  activeView,
  renderWithApp,
  track,
} from '../testing';
import { AlbumPage } from './album-page';

const ALBUM: Album = {
  id: 'al1',
  name: 'Disco Um',
  artist: 'Ana',
  artistId: 'ar1',
  year: 1999,
  coverArt: 'c1',
};
const tracks = (n: number, disc = 1): Track[] =>
  Array.from({ length: n }, (_, i) => ({
    ...track(`d${String(disc)}t${String(i)}`, `Faixa ${String(disc)}.${String(i)}`),
    discNumber: disc,
  }));

function detail(discs: Track[][]) {
  return ok({
    album: ALBUM,
    tracks: discs.flat(),
    discs: discs.map((t, i) => ({ number: i + 1, tracks: t })),
  });
}

async function setup(
  opts: {
    catalog?: FakeCatalog;
    player?: FakePlayer;
    downloads?: FakeDownloads;
    session?: FakeSession;
  } = {},
) {
  const catalog = opts.catalog ?? new FakeCatalog();
  const player = opts.player ?? new FakePlayer();
  const downloads = opts.downloads ?? new FakeDownloads();
  await renderWithApp(
    <Routes>
      <Route path="/album/:id" element={<AlbumPage />} />
    </Routes>,
    {
      services: {
        catalog,
        player,
        downloads,
        ...(opts.session === undefined ? {} : { session: opts.session }),
      },
      route: '/album/al1',
    },
  );
  return { catalog, player, downloads };
}

describe('AlbumPage', () => {
  it('shows the album header with artist link, year and track count', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(3)]);
    await setup({ catalog });
    expect(await screen.findByRole('heading', { name: 'Disco Um' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ana' })).toHaveAttribute('href', '/artist/ar1');
    expect(screen.getByText(/1999/)).toBeInTheDocument();
    expect(screen.getByText(/3 faixas/)).toBeInTheDocument();
  });

  it('plays the whole album, or from a chosen track', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(3)]);
    const { player } = await setup({ catalog });
    await userEvent.click(await screen.findByRole('button', { name: 'Tocar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tocar Faixa 1.2' }));
    expect(player.played).toEqual([
      { ids: ['d1t0', 'd1t1', 'd1t2'], startIndex: 0 },
      { ids: ['d1t0', 'd1t1', 'd1t2'], startIndex: 2 },
    ]);
  });

  it('shuffles the whole album', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(2)]);
    const { player } = await setup({ catalog });
    await userEvent.click(await screen.findByRole('button', { name: 'Aleatório' }));
    expect(player.calls).toContain('shuffle:true');
    expect(player.played).toHaveLength(1);
  });

  it('groups tracks by disc when there is more than one', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(2, 1), tracks(2, 2)]);
    await setup({ catalog });
    expect(await screen.findByRole('heading', { name: 'Disco 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Disco 2' })).toBeInTheDocument();
  });

  it('does not show disc headings for single disc albums', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(2)]);
    await setup({ catalog });
    await screen.findByRole('heading', { name: 'Disco Um' });
    expect(screen.queryByRole('heading', { name: /^Disco \d/ })).toBeNull();
  });

  it('downloads the album and then shows progress and a remove action', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(3)]);
    const { downloads } = await setup({ catalog });
    await userEvent.click(await screen.findByRole('button', { name: 'Baixar' }));
    expect(downloads.requests).toEqual([
      { ref: { kind: 'album', id: 'al1' }, ids: ['d1t0', 'd1t1', 'd1t2'] },
    ]);
    expect(await screen.findByText('Baixadas 0 de 3')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remover download' }));
    expect(downloads.removed).toEqual(['album:al1']);
  });

  it('marks a fully downloaded album as available offline', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(2)]);
    const downloads = new FakeDownloads();
    downloads.set({
      ...downloads.getView(),
      collections: { 'album:al1': { downloaded: 2, total: 2 } },
    });
    await setup({ catalog, downloads });
    expect(await screen.findByText('Disponível offline')).toBeInTheDocument();
  });

  it('disables download with an explanation when the account has no download permission', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(1)]);
    await setup({
      catalog,
      session: new FakeSession(activeView({ permissions: { download: false, share: true } })),
    });
    expect(await screen.findByRole('button', { name: 'Baixar' })).toBeDisabled();
    expect(
      screen.getByText('Sua conta não pode baixar músicas neste servidor.'),
    ).toBeInTheDocument();
  });

  it('shows the translated error from a failed download request', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(1)]);
    const downloads = new FakeDownloads();
    downloads.downloadResult = err({ kind: 'disk_full' });
    await setup({ catalog, downloads });
    await userEvent.click(await screen.findByRole('button', { name: 'Baixar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem espaço livre no dispositivo.');
  });

  it('shows a not found state', async () => {
    await setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('Conteúdo não encontrado.');
  });

  it('lists the tracks inside the labelled tracks region', async () => {
    const catalog = new FakeCatalog();
    catalog.albumResult = detail([tracks(2)]);
    await setup({ catalog });
    const list = await screen.findByRole('list', { name: 'Faixas do álbum' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });
});
