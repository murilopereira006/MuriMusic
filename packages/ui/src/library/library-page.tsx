import { useT } from '@murimusic/i18n';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart, ListMusic, Plus } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button';
import { ErrorState } from '../components/error-state';
import { Skeleton } from '../components/skeleton';
import { TextField } from '../components/text-field';
import { useServices } from '../services';
import { WriteNotice, type WriteResult } from './write-notice';

export function LibraryPage() {
  const t = useT();
  const { playlists } = useServices();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [result, setResult] = useState<WriteResult | null>(null);
  const list = useQuery({
    queryKey: ['playlists'],
    queryFn: ({ signal }) => playlists.list(signal),
  });

  const trimmed = name.trim();
  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (trimmed === '') return;
    const created = await playlists.create(trimmed, []);
    if (!created.ok) {
      setResult({ kind: 'error', error: created.error });
      return;
    }
    setResult({ kind: 'outcome', outcome: created.value });
    if (created.value.status === 'applied' || created.value.status === 'queued') {
      setOpen(false);
      setName('');
      await client.invalidateQueries({ queryKey: ['playlists'] });
    }
  };

  return (
    <section className="flex flex-col gap-6 p-4">
      <h1 className="text-2xl font-bold">{t('library.title')}</h1>
      <Link
        to="/favorites"
        className="flex min-h-14 items-center gap-3 rounded-lg bg-[var(--color-surface-1)] px-4 font-semibold hover:bg-[var(--color-surface-2)]"
      >
        <Heart aria-hidden="true" className="size-5" />
        {t('library.favorites')}
      </Link>

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t('library.playlists')}</h2>
        <Button
          variant="secondary"
          onClick={() => {
            setResult(null);
            setOpen(true);
          }}
        >
          <Plus aria-hidden="true" className="size-4" />
          {t('library.newPlaylist')}
        </Button>
      </div>
      <WriteNotice result={open ? null : result} />

      {list.isPending ? <Skeleton className="h-32" /> : null}
      {list.data?.ok === false ? (
        <ErrorState error={list.data.error} onRetry={() => void list.refetch()} />
      ) : null}
      {list.data?.ok === true && list.data.value.length === 0 ? (
        <p>{t('library.noPlaylists')}</p>
      ) : null}
      {list.data?.ok === true && list.data.value.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {list.data.value.map((playlist) => (
            <li key={playlist.id}>
              <Link
                to={`/playlist/${encodeURIComponent(playlist.id)}`}
                className="flex min-h-14 items-center gap-3 rounded-lg px-3 hover:bg-[var(--color-surface-1)]"
              >
                <ListMusic aria-hidden="true" className="size-5 shrink-0" />
                <span className="min-w-0 flex-1 truncate font-medium">{playlist.name}</span>
                <span className="text-sm text-[var(--color-text-muted)]">
                  {t('tracks.count', { count: playlist.songCount ?? 0 })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-[var(--color-surface-1)] p-5 shadow-xl">
            <Dialog.Title className="mb-3 text-lg font-bold">
              {t('library.newPlaylist')}
            </Dialog.Title>
            <Dialog.Description className="sr-only">{t('playlist.name')}</Dialog.Description>
            <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
              <TextField
                label={t('playlist.name')}
                value={name}
                maxLength={120}
                onChange={(e) => {
                  setName(e.target.value);
                }}
                autoFocus
              />
              <WriteNotice result={result} />
              <div className="flex justify-end gap-2">
                <Dialog.Close asChild>
                  <Button variant="ghost">{t('common.cancel')}</Button>
                </Dialog.Close>
                <Button type="submit" disabled={trimmed === ''}>
                  {t('playlist.create')}
                </Button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
