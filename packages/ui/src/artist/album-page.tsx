import { useT } from '@murimusic/i18n';
import { useQuery } from '@tanstack/react-query';
import { Download, Play, Shuffle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Track } from '@murimusic/core';
import { Button } from '../components/button';
import { Cover } from '../components/cover';
import { ErrorState } from '../components/error-state';
import { ShareDialog } from '../share/share-dialog';
import { Skeleton } from '../components/skeleton';
import { TrackRow } from '../components/track-row';
import { VirtualList } from '../components/virtual-list';
import { collectionId } from '../downloads/ports';
import { errorMessageKey } from '../error-messages';
import { formatDuration } from '../lib/format';
import { useDownloads, useServices, useSession } from '../services';

export function AlbumPage() {
  const { id = '' } = useParams();
  const t = useT();
  const { catalog, player, downloads } = useServices();
  const session = useSession();
  const view = useDownloads();
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ['album', id],
    queryFn: ({ signal }) => catalog.album(id, signal),
  });

  if (detail.isPending) return <Skeleton className="m-4 h-64" />;
  if (detail.data?.ok !== true) {
    return (
      <div className="p-4">
        <ErrorState
          error={detail.data?.error ?? { kind: 'unknown' }}
          onRetry={() => void detail.refetch()}
        />
      </div>
    );
  }
  const { album, tracks, discs } = detail.data.value;
  const ref = { kind: 'album', id } as const;
  const progress = view.collections[collectionId(ref)];
  const canDownload = session.status === 'active' && session.permissions.download;
  const totalMs = tracks.reduce((sum, track) => sum + (track.durationMs ?? 0), 0);
  const meta = [
    album.year === undefined ? null : t('album.year', { year: album.year }),
    t('tracks.count', { count: tracks.length }),
    formatDuration(totalMs),
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');

  const play = (from: number): void => {
    void player.playTracks(tracks, from);
  };
  const shuffle = async (): Promise<void> => {
    await player.setShuffle(true);
    await player.playTracks(tracks, 0);
  };
  const startDownload = async (): Promise<void> => {
    setDownloadError(null);
    const result = await downloads.download(ref, tracks);
    if (!result.ok) setDownloadError(t(errorMessageKey(result.error)));
  };

  const renderTrack = (track: Track, index: number) => (
    <TrackRow
      track={track}
      coverUrl={catalog.coverUrl(track.coverArt, 100)}
      onPlay={() => {
        play(index);
      }}
    />
  );

  return (
    <article className="flex flex-col gap-6 p-4">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="w-44 shrink-0 sm:w-56">
          <Cover src={catalog.coverUrl(album.coverArt, 600)} alt={album.name} />
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold">{album.name}</h1>
          <p>
            {album.artistId === undefined ? (
              album.artist
            ) : (
              <Link
                to={`/artist/${encodeURIComponent(album.artistId)}`}
                className="font-semibold hover:underline"
              >
                {album.artist}
              </Link>
            )}
          </p>
          <p className="text-sm text-[var(--color-text-muted)]">{meta}</p>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={() => {
            play(0);
          }}
        >
          <Play aria-hidden="true" className="size-4" />
          {t('album.play')}
        </Button>
        <Button variant="secondary" onClick={() => void shuffle()}>
          <Shuffle aria-hidden="true" className="size-4" />
          {t('album.shuffle')}
        </Button>
        {progress === undefined ? (
          <Button variant="secondary" disabled={!canDownload} onClick={() => void startDownload()}>
            <Download aria-hidden="true" className="size-4" />
            {t('album.download')}
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => void downloads.remove(ref)}>
            <Trash2 aria-hidden="true" className="size-4" />
            {t('album.removeDownload')}
          </Button>
        )}
        <ShareDialog ids={[album.id]} title={album.name} />
      </div>
      {progress === undefined ? null : (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {progress.total > 0 && progress.downloaded >= progress.total
            ? t('album.downloaded')
            : t('album.downloadProgress', {
                downloaded: progress.downloaded,
                total: progress.total,
              })}
        </p>
      )}
      {!canDownload && progress === undefined ? (
        <p className="text-sm text-[var(--color-text-muted)]">{t('album.noPermission')}</p>
      ) : null}
      {downloadError === null ? null : (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {downloadError}
        </p>
      )}

      {discs.length > 1 ? (
        <div className="flex flex-col gap-4">
          {discs.map((disc) => (
            <section key={disc.number} className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold">{t('album.disc', { number: disc.number })}</h2>
              {disc.tracks.map((track) => (
                <div key={track.id}>{renderTrack(track, tracks.indexOf(track))}</div>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <VirtualList
          label={t('album.tracksLabel')}
          items={tracks}
          rowHeight={60}
          getKey={(track) => track.id}
          renderRow={renderTrack}
        />
      )}
    </article>
  );
}
