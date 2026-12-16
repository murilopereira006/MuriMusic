import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { EMPTY_DOWNLOADS, FakeDownloads, renderWithApp } from '../testing';
import type { DownloadsView } from './ports';
import { DownloadsPage } from './downloads-page';

const withJobs = (over: Partial<DownloadsView> = {}): DownloadsView => ({
  ...EMPTY_DOWNLOADS,
  usage: { pinnedBytes: 250_000_000, cachedBytes: 120_000_000 },
  jobs: [
    { id: 'j1', trackId: 'a', title: 'Alfa', state: 'running' },
    { id: 'j2', trackId: 'b', title: 'Beta', state: 'queued' },
    { id: 'j3', trackId: 'c', title: 'Gama', state: 'paused' },
    { id: 'j4', trackId: 'd', title: 'Delta', state: 'failed', error: 'disk_full' },
  ],
  ...over,
});

describe('DownloadsPage', () => {
  it('shows pinned and cache usage', async () => {
    await renderWithApp(<DownloadsPage />, {
      services: { downloads: new FakeDownloads(withJobs()) },
    });
    expect(screen.getByText('Músicas baixadas: 250.0 MB')).toBeInTheDocument();
    expect(screen.getByText('Cache temporário: 120.0 MB de 1.0 GB')).toBeInTheDocument();
  });

  it('changes quality among the three options', async () => {
    const downloads = new FakeDownloads();
    await renderWithApp(<DownloadsPage />, { services: { downloads } });
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'Normal (128 kbps)' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Alta (256 kbps)' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Econômica (96 kbps)' }));
    expect(downloads.calls).toEqual(['quality:high', 'quality:economical']);
  });

  it('toggles Wi-Fi only', async () => {
    const downloads = new FakeDownloads();
    await renderWithApp(<DownloadsPage />, { services: { downloads } });
    const toggle = screen.getByRole('switch', { name: 'Baixar apenas no Wi-Fi' });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    expect(downloads.calls).toEqual(['wifiOnly:false']);
  });

  it('offers the right action for each job state', async () => {
    const downloads = new FakeDownloads(withJobs());
    await renderWithApp(<DownloadsPage />, { services: { downloads } });
    await userEvent.click(screen.getByRole('button', { name: 'Pausar Alfa' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pausar Beta' }));
    await userEvent.click(screen.getByRole('button', { name: 'Retomar Gama' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente Delta' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar Alfa' }));
    expect(downloads.calls).toEqual(['pause:j1', 'pause:j2', 'resume:j3', 'retry:j4', 'cancel:j1']);
    expect(screen.queryByRole('button', { name: 'Pausar Gama' })).toBeNull();
  });

  it('shows state labels and a translated failure reason', async () => {
    await renderWithApp(<DownloadsPage />, {
      services: { downloads: new FakeDownloads(withJobs()) },
    });
    const failed = screen.getByRole('listitem', { name: /Delta/ });
    expect(within(failed).getByText('Falhou')).toBeInTheDocument();
    expect(within(failed).getByText('Sem espaço livre no dispositivo.')).toBeInTheDocument();
  });

  it('updates live as progress arrives', async () => {
    const downloads = new FakeDownloads();
    await renderWithApp(<DownloadsPage />, { services: { downloads } });
    expect(screen.getByText('Nenhum download em andamento.')).toBeInTheDocument();
    act(() => {
      downloads.set(withJobs());
    });
    expect(screen.getByText('Alfa')).toBeInTheDocument();
  });

  it('clears only the cache, after confirmation', async () => {
    const downloads = new FakeDownloads(withJobs());
    await renderWithApp(<DownloadsPage />, { services: { downloads } });
    await userEvent.click(screen.getByRole('button', { name: 'Limpar cache' }));
    expect(downloads.calls).toEqual([]);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Suas músicas baixadas continuam salvas.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Limpar cache' }));
    expect(downloads.calls).toEqual(['clearCache']);
  });
});
