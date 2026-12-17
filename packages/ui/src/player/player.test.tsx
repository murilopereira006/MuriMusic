import type { PlaybackState, Track } from '@murimusic/core';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { FakePlayer, renderWithApp, track } from '../testing';
import { MiniPlayer } from './mini-player';
import { PlayerPage } from './player-page';

const state = (
  over: Partial<PlaybackState> = {},
  tracks: Track[] = [track('a', 'Alfa')],
): PlaybackState => ({
  queue: tracks.map((t, i) => ({ entryId: `e${String(i)}`, track: t })),
  currentEntryId: tracks.length > 0 ? 'e0' : null,
  positionMs: 65_000,
  durationMs: 200_000,
  status: 'playing',
  shuffle: false,
  repeat: 'off',
  revision: 1,
  ...over,
});

describe('MiniPlayer', () => {
  it('renders nothing when the queue is empty', async () => {
    await renderWithApp(<MiniPlayer />, { services: { player: new FakePlayer(state({}, [])) } });
    expect(screen.queryByRole('region', { name: 'Player' })).toBeNull();
  });

  it('shows the current track and links to the full player', async () => {
    await renderWithApp(<MiniPlayer />, { services: { player: new FakePlayer(state()) } });
    const region = screen.getByRole('region', { name: 'Player' });
    expect(region).toHaveTextContent('Alfa');
    expect(screen.getByRole('link', { name: 'Abrir player completo' })).toHaveAttribute(
      'href',
      '/player',
    );
  });

  it('pauses while playing, plays while paused and skips', async () => {
    const player = new FakePlayer(state());
    await renderWithApp(<MiniPlayer />, { services: { player } });
    await userEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(player.calls).toEqual(['toggle', 'next']);
    act(() => {
      player.set(state({ status: 'paused' }));
    });
    expect(screen.getByRole('button', { name: 'Reproduzir' })).toBeInTheDocument();
  });

  it('reflects native state changes without a command', async () => {
    const player = new FakePlayer(state());
    await renderWithApp(<MiniPlayer />, { services: { player } });
    act(() => {
      player.set(state({}, [track('b', 'Beta')]));
    });
    expect(screen.getByRole('region', { name: 'Player' })).toHaveTextContent('Beta');
  });
});

describe('PlayerPage', () => {
  it('prompts to pick music when nothing is playing', async () => {
    await renderWithApp(<PlayerPage />, { services: { player: new FakePlayer(state({}, [])) } });
    expect(screen.getByText('Nada tocando. Escolha uma música para começar.')).toBeInTheDocument();
  });

  it('shows title, artist, time and an accessible seek slider', async () => {
    await renderWithApp(<PlayerPage />, { services: { player: new FakePlayer(state()) } });
    expect(screen.getByRole('heading', { level: 1, name: 'Alfa' })).toBeInTheDocument();
    expect(screen.getByText('Artista · Disco')).toBeInTheDocument();
    expect(screen.getByText('1:05')).toBeInTheDocument();
    expect(screen.getByText('3:20')).toBeInTheDocument();
    const slider = screen.getByRole('slider', { name: 'Posição da faixa' });
    expect(slider).toHaveAttribute('aria-valuenow', '65');
    expect(slider).toHaveAttribute('aria-valuemax', '200');
  });

  it('seeks in milliseconds when the slider is committed with the keyboard', async () => {
    const player = new FakePlayer(state());
    await renderWithApp(<PlayerPage />, { services: { player } });
    screen.getByRole('slider', { name: 'Posição da faixa' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(player.calls).toEqual(['seek:66000']);
  });

  it('toggles shuffle and cycles repeat modes', async () => {
    const player = new FakePlayer(state());
    await renderWithApp(<PlayerPage />, { services: { player } });
    await userEvent.click(screen.getByRole('button', { name: 'Aleatório' }));
    await userEvent.click(screen.getByRole('button', { name: 'Repetição desligada' }));
    act(() => {
      player.set(state({ repeat: 'queue' }));
    });
    await userEvent.click(screen.getByRole('button', { name: 'Repetir todas' }));
    act(() => {
      player.set(state({ repeat: 'track' }));
    });
    await userEvent.click(screen.getByRole('button', { name: 'Repetir faixa' }));
    expect(player.calls).toEqual(['shuffle:true', 'repeat:queue', 'repeat:track', 'repeat:off']);
  });

  it('marks shuffle as pressed from native state', async () => {
    await renderWithApp(<PlayerPage />, {
      services: { player: new FakePlayer(state({ shuffle: true })) },
    });
    expect(screen.getByRole('button', { name: 'Aleatório' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('offers a retry on playback errors', async () => {
    const player = new FakePlayer(state({ status: 'error' }));
    await renderWithApp(<PlayerPage />, { services: { player } });
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível tocar esta faixa.');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(player.calls).toEqual(['toggle']);
  });

  it('announces buffering and favorites the track', async () => {
    await renderWithApp(<PlayerPage />, {
      services: { player: new FakePlayer(state({ status: 'buffering' })) },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    expect(screen.getByRole('button', { name: 'Favoritar Alfa' })).toBeInTheDocument();
  });

  it('goes to the previous track', async () => {
    const player = new FakePlayer(state());
    await renderWithApp(<PlayerPage />, { services: { player } });
    await userEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(player.calls).toEqual(['previous']);
  });
});

it('opens the queue directly from the transport', async () => {
  await renderWithApp(<MiniPlayer />, { services: { player: new FakePlayer(state()) } });
  expect(screen.getByRole('link', { name: 'Abrir fila' })).toHaveAttribute('href', '/queue');
});

it('exposes engine seconds on the persistent scrubber', async () => {
  await renderWithApp(<MiniPlayer />, { services: { player: new FakePlayer(state()) } });
  expect(screen.getByRole('slider', { name: 'Posição da faixa' })).toHaveAttribute(
    'aria-valuenow',
    '65',
  );
});

it('exposes volume only for an output with volume support', async () => {
  const values: number[] = [];
  const volume = {
    level: 100,
    set: (value: number) => {
      values.push(value);
      return Promise.resolve(true);
    },
  };
  await renderWithApp(<MiniPlayer />, { services: { player: new FakePlayer(state()), volume } });
  const slider = screen.getByRole('slider', { name: 'Volume' });
  slider.focus();
  await userEvent.keyboard('{ArrowLeft}');
  expect(values).toEqual([99]);
});
