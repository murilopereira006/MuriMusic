import { useT } from '@murimusic/i18n';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { AlbumCard } from '../components/album-card';
import { Button } from '../components/button';
import { ErrorState } from '../components/error-state';
import { Skeleton } from '../components/skeleton';
import type { AlbumListKind } from '../catalog/ports';
import { useServices } from '../services';
import { ALBUM_LIST_TITLES } from './home-page';

const KINDS: readonly AlbumListKind[] = ['recent', 'frequent', 'newest', 'starred', 'random'];

function parseKind(value: string | undefined): AlbumListKind | null {
  return KINDS.find((kind) => kind === value) ?? null;
}

export function AlbumListPage() {
  const { kind: rawKind } = useParams();
  const kind = parseKind(rawKind);
  const t = useT();
  const { catalog } = useServices();
  const list = useInfiniteQuery({
    queryKey: ['album-list', kind],
    enabled: kind !== null,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => catalog.albumList(kind ?? 'newest', pageParam, signal),
    getNextPageParam: (last) => (last.ok ? (last.value.nextOffset ?? undefined) : undefined),
  });

  if (kind === null) {
    return <p className="p-4">{t('error.not_found')}</p>;
  }
  const pages = list.data?.pages ?? [];
  const albums = pages.flatMap((p) => (p.ok ? p.value.items : []));
  const failure = pages.flatMap((p) => (p.ok ? [] : [p.error]))[0];
  return (
    <section className="flex flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">{t(ALBUM_LIST_TITLES[kind])}</h1>
      {list.isPending ? <Skeleton className="h-44 w-full" /> : null}
      {list.isError ? (
        <ErrorState error={{ kind: 'unknown' }} onRetry={() => void list.refetch()} />
      ) : null}
      {failure !== undefined ? (
        <ErrorState error={failure} onRetry={() => void list.refetch()} />
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
        {albums.map((a) => (
          <AlbumCard
            key={a.id}
            id={a.id}
            name={a.name}
            artist={a.artist}
            coverUrl={catalog.coverUrl(a.coverArt, 300)}
          />
        ))}
      </div>
      {list.hasNextPage ? (
        <div>
          <Button
            variant="secondary"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {t('albums.loadMore')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
