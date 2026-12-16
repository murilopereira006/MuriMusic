import { useT } from '@murimusic/i18n';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { Button } from '../components/button';
import { ErrorState } from '../components/error-state';
import { TrackRow } from '../components/track-row';
import { VirtualList } from '../components/virtual-list';
import { useServices } from '../services';

export function GenrePage() {
  const { name = '' } = useParams();
  const genre = decodeURIComponent(name);
  const t = useT();
  const { catalog, player } = useServices();
  const list = useInfiniteQuery({
    queryKey: ['genre-songs', genre],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => catalog.songsByGenre(genre, pageParam, signal),
    getNextPageParam: (last) => (last.ok ? (last.value.nextOffset ?? undefined) : undefined),
  });
  const pages = list.data?.pages ?? [];
  const songs = pages.flatMap((p) => (p.ok ? p.value.items : []));
  const failure = pages.flatMap((p) => (p.ok ? [] : [p.error]))[0];

  return (
    <section className="flex flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">{t('genre.songs', { genre })}</h1>
      {failure === undefined ? null : (
        <ErrorState error={failure} onRetry={() => void list.refetch()} />
      )}
      <VirtualList
        label={t('genre.songs', { genre })}
        items={songs}
        rowHeight={60}
        getKey={(song) => song.id}
        renderRow={(song, index) => (
          <TrackRow
            track={song}
            coverUrl={catalog.coverUrl(song.coverArt, 100)}
            onPlay={() => void player.playTracks(songs, index)}
          />
        )}
      />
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
