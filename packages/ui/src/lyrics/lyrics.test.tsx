import { err, ok, type Lyrics } from '@murimusic/core';
import { screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeCatalog, FakePlayer, FakeSession, activeView, renderWithApp, track } from '../testing';
import { activeLineIndex } from './active-line';
import { LyricsView } from './lyrics-view';

const synced: Lyrics = {
  synced: true,
  lang: 'por',
  lines: [
    { startMs: 1000, text: 'Primeira' },
    { startMs: 5000, text: 'Segunda' },
    { startMs: 9000, text: 'Terceira' },
  ],
};

describe('activeLineIndex', () => {
  it('is -1 before the first line and picks the last line already started', () => {
    expect(activeLineIndex(synced.lines, 0)).toBe(-1);
    expect(activeLineIndex(synced.lines, 1000)).toBe(0);
    expect(activeLineIndex(synced.lines, 8999)).toBe(1);
    expect(activeLineIndex(synced.lines, 60_000)).toBe(2);
  });
  it('ignores lines without a timestamp', () => {
    expect(activeLineIndex([{ text: 'x' }], 5000)).toBe(-1);
  });
  it('handles lyrics that are not sorted by the server', () => {
    const lines = [
      { startMs: 5000, text: 'b' },
      { startMs: 1000, text: 'a' },
    ];
    expect(activeLineIndex(lines, 2000)).toBe(1);
  });
});

const posState = (positionMs: number) => ({
  queue: [{ entryId: 'e0', track: track('t1', 'Alfa') }],
  currentEntryId: 'e0',
  positionMs,
  durationMs: 20_000,
  status: 'playing' as const,
  shuffle: false,
  repeat: 'off' as const,
  revision: 1,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LyricsView', () => {
  it('highlights the current line, follows playback and scrolls it into view', async () => {
    const catalog = new FakeCatalog();
    catalog.lyricsResult = ok(synced);
    const player = new FakePlayer(posState(1500));
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    await renderWithApp(<LyricsView track={track('t1', 'Alfa')} />, {
      services: { catalog, player },
    });
    const first = await screen.findByRole('button', { name: 'Primeira' });
    expect(first).toHaveAttribute('aria-current', 'true');
    act(() => {
      player.set(posState(6000));
    });
    expect(screen.getByRole('button', { name: 'Segunda' })).toHaveAttribute('aria-current', 'true');
    expect(first).not.toHaveAttribute('aria-current');
    expect(scroll).toHaveBeenCalled();
  });

  it('seeks to a line when it is selected', async () => {
    const catalog = new FakeCatalog();
    catalog.lyricsResult = ok(synced);
    const player = new FakePlayer(posState(0));
    await renderWithApp(<LyricsView track={track('t1', 'Alfa')} />, {
      services: { catalog, player },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Terceira' }));
    expect(player.calls).toEqual(['seek:9000']);
  });

  it('shows unsynchronized lyrics as plain text with no seek targets', async () => {
    const catalog = new FakeCatalog();
    catalog.lyricsResult = ok({
      synced: false,
      lang: 'por',
      lines: [{ text: 'Linha A' }, { text: 'Linha B' }],
    });
    await renderWithApp(<LyricsView track={track('t1', 'Alfa')} />, { services: { catalog } });
    expect(await screen.findByText('Linha A')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Linha A' })).toBeNull();
  });

  it('says there are no lyrics when the server has none', async () => {
    await renderWithApp(<LyricsView track={track('t1', 'Alfa')} />);
    expect(
      await screen.findByText('Nenhuma letra disponível para esta música.'),
    ).toBeInTheDocument();
  });

  it('explains missing lyrics while offline', async () => {
    await renderWithApp(<LyricsView track={track('t1', 'Alfa')} />, {
      services: { session: new FakeSession(activeView({ offline: true })) },
    });
    expect(
      await screen.findByText('A letra não foi baixada e você está sem conexão.'),
    ).toBeInTheDocument();
  });

  it('shows an error with retry', async () => {
    const catalog = new FakeCatalog();
    catalog.lyricsResult = err({ kind: 'server', status: 500 });
    await renderWithApp(<LyricsView track={track('t1', 'Alfa')} />, { services: { catalog } });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('O servidor está com problemas');
    catalog.lyricsResult = ok(synced);
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('button', { name: 'Primeira' })).toBeInTheDocument();
  });
});

it('offers to follow the current line after manual scrolling', async () => {
  const catalog = new FakeCatalog();
  catalog.lyricsResult = ok(synced);
  await renderWithApp(<LyricsView track={track('t1', 'Alfa')} />, {
    services: { catalog, player: new FakePlayer(posState(1500)) },
  });
  fireEvent.wheel(await screen.findByText('Primeira'));
  await userEvent.click(screen.getByRole('button', { name: 'Acompanhar letra' }));
  expect(screen.queryByText('Acompanhar letra')).toBeNull();
});
