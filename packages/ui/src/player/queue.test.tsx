import type { PlaybackState, Track } from '@murimusic/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakePlayer, renderWithApp, track } from '../testing';
import { QueuePage } from './queue-page';

const view = (tracks: Track[], current = 'e0'): PlaybackState => ({
  queue: tracks.map((t, i) => ({ entryId: `e${String(i)}`, track: t })),
  currentEntryId: current,
  positionMs: 0,
  durationMs: 100_000,
  status: 'playing',
  shuffle: false,
  repeat: 'off',
  revision: 1,
});

describe('QueuePage', () => {
  it('shows an empty state', async () => {
    await renderWithApp(<QueuePage />, {
      services: { player: new FakePlayer({ ...view([]), currentEntryId: null }) },
    });
    expect(screen.getByText('A fila está vazia.')).toBeInTheDocument();
  });

  it('separates now playing from up next and keeps duplicates as distinct entries', async () => {
    const player = new FakePlayer(
      view([track('a', 'Alfa'), track('b', 'Beta'), track('b', 'Beta')]),
    );
    await renderWithApp(<QueuePage />, { services: { player } });
    const now = screen.getByRole('region', { name: 'Tocando agora' });
    expect(within(now).getByText('Alfa')).toBeInTheDocument();
    const next = screen.getByRole('region', { name: 'A seguir' });
    expect(within(next).getAllByText('Beta')).toHaveLength(2);
  });

  it('removes the exact entry that was chosen', async () => {
    const player = new FakePlayer(
      view([track('a', 'Alfa'), track('b', 'Beta'), track('b', 'Beta')]),
    );
    await renderWithApp(<QueuePage />, { services: { player } });
    const buttons = screen.getAllByRole('button', { name: 'Remover Beta da fila' });
    await userEvent.click(buttons[1] as HTMLElement);
    expect(player.calls).toEqual(['remove:e2']);
  });

  it('reorders with buttons and stops at the edges', async () => {
    const player = new FakePlayer(
      view([track('a', 'Alfa'), track('b', 'Beta'), track('c', 'Gama')]),
    );
    await renderWithApp(<QueuePage />, { services: { player } });
    expect(screen.queryByRole('button', { name: 'Subir Alfa' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Descer Gama' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Descer Beta' }));
    await userEvent.click(screen.getByRole('button', { name: 'Subir Gama' }));
    expect(player.calls).toEqual(['move:e1:2', 'move:e2:1']);
  });

  it('jumps to an entry', async () => {
    const player = new FakePlayer(view([track('a', 'Alfa'), track('b', 'Beta')]));
    await renderWithApp(<QueuePage />, { services: { player } });
    await userEvent.click(screen.getByRole('button', { name: 'Tocar Beta agora' }));
    expect(player.calls).toEqual(['jumpTo:e1']);
  });

  it('clears the queue only after confirmation', async () => {
    const player = new FakePlayer(view([track('a', 'Alfa')]));
    await renderWithApp(<QueuePage />, { services: { player } });
    await userEvent.click(screen.getByRole('button', { name: 'Limpar fila' }));
    expect(player.calls).toEqual([]);
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Limpar fila' }),
    );
    expect(player.calls).toEqual(['clear']);
  });
});

it('does not label previous tracks as upcoming', async () => {
  const player = new FakePlayer(
    view([track('a', 'Alfa'), track('b', 'Beta'), track('c', 'Gama')], 'e1'),
  );
  await renderWithApp(<QueuePage />, { services: { player } });
  expect(within(screen.getByRole('region', { name: 'A seguir' })).queryByText('Alfa')).toBeNull();
  expect(screen.getByText('Alfa')).toBeInTheDocument();
});
