import { DownloadAction } from '../downloads/download-action';
import { Cover } from '../components/cover';
import { formatDuration } from '../lib/format';
import { useT } from '@murimusic/i18n';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Play, Shuffle, Trash2, X } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Button } from '../components/button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { ErrorState } from '../components/error-state';
import { IconButton } from '../components/icon-button';
import { ShareDialog } from '../share/share-dialog';
import { Skeleton } from '../components/skeleton';
import { TextField } from '../components/text-field';
import { TrackRow } from '../components/track-row';
import { VirtualList } from '../components/virtual-list';
import { useServices } from '../services';
import type { ConflictChoice } from './ports';
import { WriteNotice, type WriteResult } from './write-notice';

export function PlaylistPage() {
  const { id = '' } = useParams();
  const t = useT();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { playlists, catalog, player } = useServices();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [result, setResult] = useState<WriteResult | null>(null);

  const query = useQuery({
    queryKey: ['playlist', id],
    queryFn: ({ signal }) => playlists.get(id, signal),
  });

  if (query.isPending) return <Skeleton className="m-4 h-48" />;
  if (query.data?.ok !== true) {
    return (
      <div className="p-4">
        <ErrorState
          error={query.data?.error ?? { kind: 'unknown' }}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  const { detail, editable, conflict } = query.data.value;
  const { playlist, tracks } = detail;

  const run = async (
    action: () => ReturnType<typeof playlists.delete>,
    after?: () => void,
  ): Promise<void> => {
    const outcome = await action();
    if (!outcome.ok) {
      setResult({ kind: 'error', error: outcome.error });
      return;
    }
    setResult({ kind: 'outcome', outcome: outcome.value });
    if (outcome.value.status === 'applied' || outcome.value.status === 'queued') {
      await client.invalidateQueries({ queryKey: ['playlist', id] });
      await client.invalidateQueries({ queryKey: ['playlists'] });
      after?.();
    }
  };

  const save = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    const next = name.trim();
    if (next === '' || next === playlist.name) {
      setEditing(false);
      return;
    }
    await run(
      () => playlists.rename(id, next),
      () => {
        setEditing(false);
      },
    );
  };
  const resolve = (choice: ConflictChoice): void => {
    void run(() => playlists.resolveConflict(id, choice));
  };

  return (
    <article className="flex flex-col gap-4 p-4">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="w-44 shrink-0">
          <Cover src={catalog.coverUrl(playlist.coverArt ?? tracks[0]?.coverArt, 400)} alt="" />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          {editing ? (
            <form onSubmit={(e) => void save(e)} className="flex items-end gap-2">
              <TextField
                label={t('playlist.name')}
                value={name}
                maxLength={120}
                onChange={(e) => {
                  setName(e.target.value);
                }}
                autoFocus
              />
              <Button type="submit">{t('playlist.save')}</Button>
            </form>
          ) : (
            <h1 className="text-3xl font-bold">{playlist.name}</h1>
          )}
          <p className="text-sm text-[var(--color-text-muted)]">
            {[
              playlist.owner,
              playlist.public === undefined
                ? null
                : t(playlist.public ? 'playlist.public' : 'playlist.private'),
              t('tracks.count', { count: tracks.length }),
              tracks.length > 0 && tracks.every((track) => track.durationMs !== undefined)
                ? formatDuration(tracks.reduce((n, track) => n + (track.durationMs ?? 0), 0))
                : null,
            ]
              .filter((part): part is string => part !== undefined && part !== null)
              .join(' · ')}
          </p>
        </div>
      </header>

      {conflict ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg bg-[var(--color-surface-2)] p-4"
        >
          <p className="font-semibold">{t('playlist.conflictTitle')}</p>
          <p className="text-sm">{t('playlist.conflictBody')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                resolve('keep_mine');
              }}
            >
              {t('playlist.keepMine')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                resolve('keep_theirs');
              }}
            >
              {t('playlist.keepTheirs')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                resolve('keep_both');
              }}
            >
              {t('playlist.keepBoth')}
            </Button>
          </div>
        </div>
      ) : null}

      {!editable ? (
        <p className="text-sm text-[var(--color-text-muted)]">
          {t(playlist.readonly === true ? 'playlist.readonly' : 'playlist.notOwner')}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button disabled={tracks.length === 0} onClick={() => void player.playTracks(tracks, 0)}>
          <Play aria-hidden="true" className="size-4" />
          {t('album.play')}
        </Button>
        <Button
          variant="secondary"
          disabled={!tracks.length}
          onClick={() => void player.setShuffle(true).then(() => player.playTracks(tracks, 0))}
        >
          <Shuffle size={16} aria-hidden="true" />
          {t('album.shuffle')}
        </Button>
        <DownloadAction collection={{ kind: 'playlist', id }} tracks={tracks} />
        <ShareDialog ids={[id]} title={playlist.name} />
        {editable ? (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setName(playlist.name);
                setEditing(true);
              }}
            >
              <Pencil aria-hidden="true" className="size-4" />
              {t('playlist.rename')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirmDelete(true);
              }}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              {t('playlist.delete')}
            </Button>
          </>
        ) : null}
      </div>
      <WriteNotice result={result} />

      {tracks.length === 0 ? (
        <p>{t('playlist.empty')}</p>
      ) : (
        <VirtualList
          label={playlist.name}
          items={tracks}
          rowHeight={60}
          getKey={(track, index) => `${track.id}:${String(index)}`}
          renderRow={(track, index) => (
            <TrackRow
              track={track}
              coverUrl={catalog.coverUrl(track.coverArt, 100)}
              onPlay={() => void player.playTracks(tracks, index)}
              actions={
                editable ? (
                  <IconButton
                    label={t('playlist.removeTrack', { title: track.title })}
                    icon={<X aria-hidden="true" className="size-5" />}
                    onClick={() => void run(() => playlists.removeAt(id, index))}
                  />
                ) : undefined
              }
            />
          )}
        />
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('playlist.deleteTitle')}
        description={t('playlist.deleteBody')}
        confirmLabel={t('playlist.delete')}
        cancelLabel={t('common.cancel')}
        destructive
        onConfirm={() =>
          void run(
            () => playlists.delete(id),
            () => void navigate('/library'),
          )
        }
      />
    </article>
  );
}
