import { IconButton } from '../components/icon-button';
import { Cover } from '../components/cover';
import { useT } from '@murimusic/i18n';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutGrid, List, Download, Heart, ListMusic, Plus } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '../components/button';
import { ErrorState } from '../components/error-state';
import { Skeleton } from '../components/skeleton';
import { TextField } from '../components/text-field';
import { useServices } from '../services';
import { WriteNotice, type WriteResult } from './write-notice';

export function LibraryPage() {
  const t = useT();
  const { playlists, catalog } = useServices();
  const client = useQueryClient();
  const [filter, setFilter] = useState('');
  const [grid, setGrid] = useState(() => localStorage.getItem('muri.library.grid') === 'true');
  const [sort, setSort] = useState(() =>
    localStorage.getItem('muri.library.sort') === 'name' ? 'name' : 'original',
  );
  const chooseGrid = (next: boolean) => {
    setGrid(next);
    localStorage.setItem('muri.library.grid', String(next));
  };
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const creating = params.has('create');
  const [name, setName] = useState('');
  const [result, setResult] = useState<WriteResult | null>(null);
  const list = useQuery({
    queryKey: ['playlists'],
    queryFn: ({ signal }) => playlists.list(signal),
  });

  const filtered = list.data?.ok
    ? list.data.value.filter((p) =>
        p.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
      )
    : [];
  if (sort === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name));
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
      if (creating) setParams({}, { replace: true });
      setName('');
      await client.invalidateQueries({ queryKey: ['playlists'] });
    }
  };

  return (
    <section className="flex flex-col gap-6 p-4">
      <h1 className="text-2xl font-bold">{t('library.title')}</h1>
      <div className="grid gap-2 sm:grid-cols-2">
        <Link
          className="flex min-h-14 items-center gap-3 rounded-lg bg-[var(--color-surface-2)] px-4 font-semibold hover:bg-[var(--hover)]"
          to="/downloads"
        >
          <Download aria-hidden="true" />
          {t('nav.downloads')}
        </Link>
        <Link
          to="/favorites"
          className="flex min-h-14 items-center gap-3 rounded-lg bg-[var(--color-surface-2)] px-4 font-semibold hover:bg-[var(--hover)]"
        >
          <Heart aria-hidden="true" className="size-5" />
          {t('library.favorites')}
        </Link>
      </div>
      <div className="flex flex-wrap gap-4">
        <Link className="underline underline-offset-4" to="/albums/newest">
          {t('home.newest')}
        </Link>
        <Link className="underline underline-offset-4" to="/search">
          {t('search.genres')}
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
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
      <TextField
        type="search"
        label={t('library.filter')}
        value={filter}
        onChange={(e) => {
          setFilter(e.target.value);
        }}
      />
      <div className="flex flex-wrap items-center gap-1">
        <select
          aria-label={t('library.sort')}
          className="mr-auto min-h-11 rounded-md bg-[var(--color-surface-2)] px-3 text-sm"
          value={sort}
          onChange={(e) => {
            setSort(e.currentTarget.value);
            localStorage.setItem('muri.library.sort', e.currentTarget.value);
          }}
        >
          <option value="original">{t('library.default')}</option>
          <option value="name">{t('artist.sortName')}</option>
        </select>
        <IconButton
          label={t('library.grid')}
          pressed={grid}
          icon={<LayoutGrid aria-hidden="true" />}
          onClick={() => {
            chooseGrid(true);
          }}
        />
        <IconButton
          label={t('library.list')}
          pressed={!grid}
          icon={<List aria-hidden="true" />}
          onClick={() => {
            chooseGrid(false);
          }}
        />
      </div>
      {filter && !filtered.length ? (
        <p role="status">{t('search.noResults', { query: filter })}</p>
      ) : null}
      <WriteNotice result={open ? null : result} />

      {list.isPending ? <Skeleton className="h-32" /> : null}
      {list.data?.ok === false ? (
        <ErrorState error={list.data.error} onRetry={() => void list.refetch()} />
      ) : null}
      {list.data?.ok === true && list.data.value.length === 0 ? (
        <p>{t('library.noPlaylists')}</p>
      ) : null}
      {list.data?.ok === true && list.data.value.length > 0 ? (
        <ul
          className={
            grid
              ? 'grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2'
              : 'flex flex-col gap-1'
          }
        >
          {filtered.map((playlist) => (
            <li key={playlist.id}>
              <Link
                to={`/playlist/${encodeURIComponent(playlist.id)}`}
                className={
                  grid
                    ? 'flex flex-col gap-2 rounded-lg p-2 hover:bg-[var(--hover)]'
                    : 'flex min-h-14 items-center gap-3 rounded-lg px-3 hover:bg-[var(--hover)]'
                }
              >
                <div className={grid ? 'w-full' : 'size-11 shrink-0'}>
                  <Cover alt="" src={catalog.coverUrl(playlist.coverArt, grid ? 300 : 100)} />
                </div>
                <span className="min-w-0 flex-1 truncate font-medium">{playlist.name}</span>
                <span className="text-sm text-[var(--color-text-muted)]">
                  {playlist.songCount === undefined
                    ? null
                    : t('tracks.count', { count: playlist.songCount })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      <Dialog.Root
        open={open || creating}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next && creating) setParams({}, { replace: true });
        }}
      >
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

export function PlaylistLinks() {
  const { playlists } = useServices();
  const t = useT();
  const [filter, setFilter] = useState('');
  const list = useQuery({
    queryKey: ['playlists'],
    queryFn: ({ signal }) => playlists.list(signal),
    staleTime: 30000,
  });
  const items = list.data?.ok ? list.data.value : [];
  return (
    <section className="mt-4 hidden min-h-0 overflow-y-auto md:block">
      <Link
        className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold"
        to="/library?create=1"
      >
        <Plus aria-hidden="true" size={20} />
        {t('library.newPlaylist')}
      </Link>
      {items.length > 5 ? (
        <input
          className="my-2 min-h-11 w-full rounded-md border border-[var(--control-edge)] px-2 text-sm"
          aria-label={t('library.filter')}
          placeholder={t('library.filter')}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
          }}
        />
      ) : null}
      {items
        .filter((item) => item.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
        .map((item) => (
          <Link
            key={item.id}
            className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm"
            to={'/playlist/' + encodeURIComponent(item.id)}
          >
            <ListMusic size={20} aria-hidden="true" />
            <span className="truncate">{item.name}</span>
          </Link>
        ))}
    </section>
  );
}
