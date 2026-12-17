import type { Album, AppError, Result } from '@murimusic/core';
import { useT, type MessageKey } from '@murimusic/i18n';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { AlbumCard } from '../components/album-card';
import { ErrorState } from '../components/error-state';
import { Skeleton } from '../components/skeleton';
import type { AlbumListKind, HomeData } from '../catalog/ports';
import { useServices, useSession } from '../services';

const SECTIONS: readonly {
  readonly key: keyof HomeData;
  readonly kind: AlbumListKind;
  readonly title: MessageKey;
}[] = [
  { key: 'recent', kind: 'recent', title: 'home.recent' },
  { key: 'frequent', kind: 'frequent', title: 'home.frequent' },
  { key: 'newest', kind: 'newest', title: 'home.newest' },
  { key: 'starred', kind: 'starred', title: 'home.starred' },
  { key: 'discover', kind: 'random', title: 'home.discover' },
];

export const ALBUM_LIST_TITLES: Readonly<Record<AlbumListKind, MessageKey>> = {
  recent: 'home.recent',
  frequent: 'home.frequent',
  newest: 'home.newest',
  starred: 'home.starred',
  random: 'home.discover',
};

function Shelf({
  titleId,
  children,
}: {
  readonly titleId: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div aria-labelledby={titleId} role="region" className="flex flex-col gap-2">
      {children}
    </div>
  );
}

export function HomePage() {
  const t = useT();
  const { catalog, offline } = useServices();
  const session = useSession();
  const home = useQuery({
    queryKey: ['home'],
    queryFn: ({ signal }) => catalog.loadHome(signal),
  });
  const isOffline = session.status === 'active' && session.offline;

  if (home.isPending) {
    return (
      <div
        role="status"
        aria-label={t('common.loading')}
        className="discovery flex flex-col gap-6 p-4"
      >
        <Skeleton className="h-8 w-48" />
        <div className="flex gap-3">
          {[0, 1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-44 w-36" />
          ))}
        </div>
      </div>
    );
  }
  if (home.isError) {
    return (
      <div className="p-4">
        <ErrorState error={{ kind: 'unknown' }} onRetry={() => void home.refetch()} />
      </div>
    );
  }

  const data = home.data;
  const results = SECTIONS.map((section) => ({ ...section, result: data[section.key] }));
  const allFailed = results.every((s) => !s.result.ok);
  const allEmpty = results.every((s) => s.result.ok && s.result.value.length === 0);
  const downloaded = offline.downloadedAlbums();
  const showDownloaded = (isOffline || allFailed) && downloaded.length > 0;

  return (
    <div className="discovery flex flex-col gap-6 p-4">
      <h1 className="text-3xl font-bold">{t('home.title')}</h1>
      {isOffline ? (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {t('settings.offlineBadge')}
        </p>
      ) : null}

      {showDownloaded ? (
        <Shelf titleId="shelf-downloaded">
          <h2 id="shelf-downloaded" className="text-xl font-bold">
            {t('home.downloaded')}
          </h2>
          <div className="flex snap-x gap-2 overflow-x-auto p-1 pb-3">
            {downloaded.map((a) => (
              <AlbumCard
                key={a.albumId}
                id={a.albumId}
                name={a.name}
                artist={a.artist}
                coverUrl={catalog.coverUrl(a.coverArt, 300)}
              />
            ))}
          </div>
        </Shelf>
      ) : null}

      {results.map(({ key, kind, title, result }) => {
        if (result.ok && result.value.length === 0) return null;
        if (!result.ok && showDownloaded && isSilentOffline(result)) return null;
        return (
          <Shelf key={key} titleId={`shelf-${key}`}>
            <div className="flex items-baseline justify-between">
              <h2 id={`shelf-${key}`} className="text-xl font-bold">
                {t(title)}
              </h2>
              {result.ok ? (
                <Link
                  to={`/albums/${kind}`}
                  className="text-sm text-[var(--color-text-muted)] hover:underline"
                >
                  {t('home.seeAll')}
                </Link>
              ) : null}
            </div>
            {result.ok ? (
              <div className="flex snap-x gap-2 overflow-x-auto p-1 pb-3">
                {result.value.map((a: Album) => (
                  <AlbumCard
                    key={a.id}
                    id={a.id}
                    name={a.name}
                    artist={a.artist}
                    coverUrl={catalog.coverUrl(a.coverArt, 300)}
                  />
                ))}
              </div>
            ) : (
              <ErrorState error={result.error} onRetry={() => void home.refetch()} />
            )}
          </Shelf>
        );
      })}

      {allEmpty ? (
        <div className="flex flex-col gap-1 py-8 text-center">
          <p className="text-xl font-bold">{t('home.empty')}</p>
          <p className="text-sm text-[var(--color-text-muted)]">{t('home.emptyHint')}</p>
        </div>
      ) : null}
    </div>
  );
}

function isSilentOffline(result: Result<unknown, AppError>): boolean {
  return !result.ok && (result.error.kind === 'network' || result.error.kind === 'timeout');
}
