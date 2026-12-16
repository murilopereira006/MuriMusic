import { err, ok, type Album } from '@murimusic/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeCatalog, FakeSession, activeView, album, renderWithApp } from '../testing';
import { HomePage } from './home-page';

const albums = (prefix: string, n: number): Album[] =>
  Array.from({ length: n }, (_, i) =>
    album(`${prefix}${String(i)}`, `${prefix} álbum ${String(i)}`),
  );

describe('HomePage', () => {
  it('shows each non-empty section with its albums linking to the album page', async () => {
    const catalog = new FakeCatalog();
    catalog.home = {
      recent: ok(albums('r', 2)),
      frequent: ok([]),
      newest: ok(albums('n', 1)),
      starred: ok([]),
      discover: ok([]),
    };
    await renderWithApp(<HomePage />, { services: { catalog } });
    const recent = await screen.findByRole('region', { name: 'Tocados recentemente' });
    expect(within(recent).getAllByRole('link', { name: /álbum/ })).toHaveLength(2);
    expect(within(recent).getByRole('link', { name: /r álbum 0/ })).toHaveAttribute(
      'href',
      '/album/r0',
    );
    expect(screen.getByRole('region', { name: 'Adicionados recentemente' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Mais tocados' })).toBeNull();
  });

  it('offers a link to the full list of each section', async () => {
    const catalog = new FakeCatalog();
    catalog.home = { ...emptyHome(), newest: ok(albums('n', 3)) };
    await renderWithApp(<HomePage />, { services: { catalog } });
    const section = await screen.findByRole('region', { name: 'Adicionados recentemente' });
    expect(within(section).getByRole('link', { name: 'Ver tudo' })).toHaveAttribute(
      'href',
      '/albums/newest',
    );
  });

  it('keeps working sections visible when another one fails and lets the user retry only that one', async () => {
    const catalog = new FakeCatalog();
    catalog.home = {
      ...emptyHome(),
      recent: ok(albums('r', 1)),
      frequent: err({ kind: 'server', status: 500 }),
    };
    await renderWithApp(<HomePage />, { services: { catalog } });
    expect(await screen.findByRole('region', { name: 'Tocados recentemente' })).toBeInTheDocument();
    const failed = screen.getByRole('region', { name: 'Mais tocados' });
    expect(within(failed).getByRole('alert')).toHaveTextContent('O servidor está com problemas');
    catalog.home = { ...catalog.home, frequent: ok(albums('f', 1)) };
    await userEvent.click(within(failed).getByRole('button', { name: 'Tentar novamente' }));
    expect(
      await within(screen.getByRole('region', { name: 'Mais tocados' })).findByRole('link', {
        name: /f álbum 0/,
      }),
    ).toBeInTheDocument();
    expect(catalog.homeCalls).toBe(2);
  });

  it('suggests random albums when there is no listening history', async () => {
    const catalog = new FakeCatalog();
    catalog.home = { ...emptyHome(), discover: ok(albums('d', 2)) };
    await renderWithApp(<HomePage />, { services: { catalog } });
    expect(await screen.findByRole('region', { name: 'Para descobrir' })).toBeInTheDocument();
  });

  it('explains an empty library', async () => {
    const catalog = new FakeCatalog();
    catalog.home = emptyHome();
    await renderWithApp(<HomePage />, { services: { catalog } });
    expect(await screen.findByText('Sua biblioteca ainda está vazia')).toBeInTheDocument();
  });

  it('falls back to downloaded albums when the server is unreachable', async () => {
    const catalog = new FakeCatalog();
    catalog.home = {
      recent: err({ kind: 'network' }),
      frequent: err({ kind: 'network' }),
      newest: err({ kind: 'network' }),
      starred: err({ kind: 'network' }),
      discover: ok([]),
    };
    await renderWithApp(<HomePage />, {
      services: {
        catalog,
        session: new FakeSession(activeView({ offline: true })),
        offline: {
          downloadedAlbums: () => [
            { albumId: 'a1', name: 'Disco baixado', artist: 'Ana', trackCount: 3 },
          ],
          searchTracks: () => [],
        },
      },
    });
    const downloaded = await screen.findByRole('region', { name: 'Baixados neste dispositivo' });
    expect(within(downloaded).getByRole('link', { name: /Disco baixado/ })).toHaveAttribute(
      'href',
      '/album/a1',
    );
    expect(screen.getByText('Servidor indisponível: usando dados salvos')).toBeInTheDocument();
  });

  it('shows loading placeholders first', async () => {
    const catalog = new FakeCatalog();
    catalog.homeGate = new Promise(() => undefined);
    await renderWithApp(<HomePage />, { services: { catalog } });
    expect(screen.getByRole('status', { name: 'Carregando…' })).toBeInTheDocument();
  });
});

function emptyHome() {
  return {
    recent: ok([] as Album[]),
    frequent: ok([] as Album[]),
    newest: ok([] as Album[]),
    starred: ok([] as Album[]),
    discover: ok([] as Album[]),
  };
}
