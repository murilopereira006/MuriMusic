import { ok, err, type Playlist, type Track } from '@murimusic/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import {
  FakePlayer,
  FakePlaylists,
  FakeSession,
  activeView,
  renderWithApp,
  track,
} from '../testing';
import type { PlaylistView } from './ports';
import { LibraryPage } from './library-page';
import { PlaylistPage } from './playlist-page';

const pl = (id: string, name: string, extra: Partial<Playlist> = {}): Playlist => ({
  id,
  name,
  owner: 'ana',
  songCount: 2,
  ...extra,
});
const view = (p: Playlist, tracks: Track[], extra: Partial<PlaylistView> = {}): PlaylistView => ({
  detail: { playlist: p, tracks },
  editable: true,
  conflict: false,
  ...extra,
});

async function openPlaylist(playlists: FakePlaylists, player = new FakePlayer()) {
  await renderWithApp(
    <Routes>
      <Route path="/playlist/:id" element={<PlaylistPage />} />
      <Route path="/library" element={<p>biblioteca</p>} />
    </Routes>,
    {
      services: { playlists, player, session: new FakeSession(activeView({ username: 'ana' })) },
      route: '/playlist/p1',
    },
  );
  return player;
}

describe('LibraryPage', () => {
  it('lists playlists with links and a favorites entry', async () => {
    const playlists = new FakePlaylists();
    playlists.lists = ok([pl('p1', 'Treino'), pl('p2', 'Estudo', { songCount: 1 })]);
    await renderWithApp(<LibraryPage />, { services: { playlists } });
    expect(await screen.findByRole('link', { name: /Treino/ })).toHaveAttribute(
      'href',
      '/playlist/p1',
    );
    expect(screen.getByRole('link', { name: /Estudo/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Favoritos' })).toHaveAttribute('href', '/favorites');
  });

  it('creates a playlist from a validated name', async () => {
    const playlists = new FakePlaylists();
    await renderWithApp(<LibraryPage />, { services: { playlists } });
    await userEvent.click(await screen.findByRole('button', { name: 'Nova playlist' }));
    const dialog = screen.getByRole('dialog');
    const create = within(dialog).getByRole('button', { name: 'Criar' });
    expect(create).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Nome da playlist'), '  Viagem  ');
    await userEvent.click(create);
    expect(playlists.calls).toEqual(['create:Viagem:']);
  });

  it('tells the user when the creation could not be confirmed', async () => {
    const playlists = new FakePlaylists();
    playlists.outcome = ok({ status: 'uncertain' });
    await renderWithApp(<LibraryPage />, { services: { playlists } });
    await userEvent.click(await screen.findByRole('button', { name: 'Nova playlist' }));
    await userEvent.type(screen.getByLabelText('Nome da playlist'), 'X');
    await userEvent.click(screen.getByRole('button', { name: 'Criar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível confirmar');
  });

  it('shows an empty state', async () => {
    await renderWithApp(<LibraryPage />);
    expect(await screen.findByText('Você ainda não tem playlists.')).toBeInTheDocument();
  });
});

describe('PlaylistPage', () => {
  it('plays from a track', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set(
      'p1',
      ok(view(pl('p1', 'Treino'), [track('a', 'Alfa'), track('b', 'Beta')])),
    );
    const player = await openPlaylist(playlists);
    await userEvent.click(await screen.findByRole('button', { name: 'Tocar Beta' }));
    expect(player.played).toEqual([{ ids: ['a', 'b'], startIndex: 1 }]);
  });

  it('removes a track by position, even when it appears twice', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set(
      'p1',
      ok(view(pl('p1', 'Treino'), [track('a', 'Alfa'), track('a', 'Alfa')])),
    );
    await openPlaylist(playlists);
    const buttons = await screen.findAllByRole('button', { name: 'Remover Alfa da playlist' });
    await userEvent.click(buttons[1] as HTMLElement);
    expect(playlists.calls).toEqual(['removeAt:p1:1']);
  });

  it('renames inline', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set('p1', ok(view(pl('p1', 'Treino'), [])));
    await openPlaylist(playlists);
    await userEvent.click(await screen.findByRole('button', { name: 'Renomear' }));
    const field = screen.getByLabelText('Nome da playlist');
    await userEvent.clear(field);
    await userEvent.type(field, 'Corrida');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(playlists.calls).toEqual(['rename:p1:Corrida']);
  });

  it('hides editing for read-only playlists and explains why', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set(
      'p1',
      ok(view(pl('p1', 'Smart', { readonly: true }), [track('a', 'Alfa')], { editable: false })),
    );
    await openPlaylist(playlists);
    expect(await screen.findByText('Esta playlist é somente leitura.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Renomear' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remover Alfa/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir playlist' })).toBeNull();
  });

  it('explains playlists owned by someone else', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set(
      'p1',
      ok(view(pl('p1', 'Deles', { owner: 'bia' }), [], { editable: false })),
    );
    await openPlaylist(playlists);
    expect(
      await screen.findByText('Esta playlist pertence a outro usuário e não pode ser editada.'),
    ).toBeInTheDocument();
  });

  it('asks before deleting and then returns to the library', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set('p1', ok(view(pl('p1', 'Treino'), [])));
    await openPlaylist(playlists);
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir playlist' }));
    expect(playlists.calls).toEqual([]);
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir playlist' }));
    expect(playlists.calls).toEqual(['delete:p1']);
    expect(await screen.findByText('biblioteca')).toBeInTheDocument();
  });

  it('informs when an edit was queued offline', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set('p1', ok(view(pl('p1', 'Treino'), [track('a', 'Alfa')])));
    playlists.outcome = ok({ status: 'queued' });
    await openPlaylist(playlists);
    await userEvent.click(await screen.findByRole('button', { name: 'Remover Alfa da playlist' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Sem conexão: a alteração será enviada',
    );
  });

  it('offers the three conflict resolutions', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set(
      'p1',
      ok(view(pl('p1', 'Treino'), [track('a', 'Alfa')], { conflict: true })),
    );
    await openPlaylist(playlists);
    expect(await screen.findByText('Esta playlist mudou no servidor')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Manter as duas' }));
    expect(playlists.calls).toEqual(['resolve:p1:keep_both']);
  });

  it('shows not found', async () => {
    await openPlaylist(new FakePlaylists());
    expect(await screen.findByRole('alert')).toHaveTextContent('Conteúdo não encontrado.');
  });

  it('shows the translated error of a failed write', async () => {
    const playlists = new FakePlaylists();
    playlists.views.set('p1', ok(view(pl('p1', 'Treino'), [track('a', 'Alfa')])));
    playlists.outcome = err({ kind: 'permission' });
    await openPlaylist(playlists);
    await userEvent.click(await screen.findByRole('button', { name: 'Remover Alfa da playlist' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sua conta não tem permissão');
  });
});

it('filters the playlist collection locally', async () => {
  const playlists = new FakePlaylists();
  playlists.lists = ok([pl('p1', 'Treino'), pl('p2', 'Estudo')]);
  await renderWithApp(<LibraryPage />, { services: { playlists } });
  await screen.findByText('Estudo');
  await userEvent.type(screen.getByRole('searchbox'), 'tre');
  expect(screen.queryByText('Estudo')).toBeNull();
  expect(screen.getByText('Treino')).toBeInTheDocument();
});
