import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakePlayer, renderWithApp, track } from '../testing';
import { GlobalShortcuts } from './global-shortcuts';

const playing = {
  queue: [{ entryId: 'e0', track: track('a', 'Alfa') }],
  currentEntryId: 'e0',
  positionMs: 30_000,
  durationMs: 100_000,
  status: 'playing' as const,
  shuffle: false,
  repeat: 'off' as const,
  revision: 1,
};

async function setup(player = new FakePlayer(playing)) {
  await renderWithApp(
    <>
      <GlobalShortcuts />
      <Routes>
        <Route path="/" element={<input type="text" aria-label="campo" />} />
        <Route path="/search" element={<input type="search" aria-label="busca" />} />
      </Routes>
    </>,
    { services: { player } },
  );
  return player;
}

describe('GlobalShortcuts', () => {
  it('controls playback from the keyboard', async () => {
    const player = await setup();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
    await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('{ArrowLeft}');
    await userEvent.keyboard('s');
    expect(player.calls).toEqual([
      'toggle',
      'next',
      'previous',
      'seek:40000',
      'seek:20000',
      'shuffle:true',
    ]);
  });

  it('does not fire while typing in a field', async () => {
    const player = await setup();
    await userEvent.click(screen.getByLabelText('campo'));
    await userEvent.keyboard(' s/');
    expect(player.calls).toEqual([]);
  });

  it('clamps seeking inside the track', async () => {
    const player = await setup(new FakePlayer({ ...playing, positionMs: 95_000 }));
    await userEvent.keyboard('{ArrowRight}');
    expect(player.calls).toEqual(['seek:100000']);
  });

  it('opens search and focuses its field with /', async () => {
    await setup();
    await userEvent.keyboard('/');
    expect(await screen.findByLabelText('busca')).toBeInTheDocument();
    await new Promise((r) => requestAnimationFrame(r));
    expect(screen.getByLabelText('busca')).toHaveFocus();
  });

  it('lists the shortcuts with ? and closes with Escape', async () => {
    await setup();
    await userEvent.keyboard('?');
    const dialog = await screen.findByRole('dialog', { name: 'Atalhos de teclado' });
    expect(dialog).toHaveTextContent('Reproduzir ou pausar');
    expect(dialog).toHaveTextContent('Ir para a busca');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
