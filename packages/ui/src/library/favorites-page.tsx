import { useT } from '@murimusic/i18n';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { AlbumCard } from '../components/album-card';
import { ErrorState } from '../components/error-state';
import { Skeleton } from '../components/skeleton';
import { TrackRow } from '../components/track-row';
import { useServices } from '../services';

export function FavoritesPage() {
  const t = useT();
  const { favorites, catalog, player } = useServices();
  const starred = useQuery({
    queryKey: ['starred'],
    queryFn: ({ signal }) => favorites.starred(signal),
  });

  let body;
  if (starred.isPending) body = <Skeleton className="h-40" />;
  else if (starred.data?.ok !== true) {
    body = (
      <ErrorState
        error={starred.data?.error ?? { kind: 'unknown' }}
        onRetry={() => void starred.refetch()}
      />
    );
  } else {
    const { songs, albums, artists } = starred.data.value;
    if (songs.length + albums.length + artists.length === 0) body = <p>{t('favorites.empty')}</p>;
    else {
      body = (
        <div className="flex flex-col gap-6">
          {songs.length > 0 ? (
            <section role="region" aria-labelledby="fav-songs" className="flex flex-col gap-1">
              <h2 id="fav-songs" className="text-lg font-semibold">
                {t('favorites.songs')}
              </h2>
              {songs.map((song, index) => (
                <TrackRow
                  key={song.id}
                  track={song}
                  coverUrl={catalog.coverUrl(song.coverArt, 100)}
                  onPlay={() => void player.playTracks(songs, index)}
                />
              ))}
            </section>
          ) : null}
          {albums.length > 0 ? (
            <section role="region" aria-labelledby="fav-albums" className="flex flex-col gap-2">
              <h2 id="fav-albums" className="text-lg font-semibold">
                {t('favorites.albums')}
              </h2>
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
            </section>
          ) : null}
          {artists.length > 0 ? (
            <section role="region" aria-labelledby="fav-artists" className="flex flex-col gap-2">
              <h2 id="fav-artists" className="text-lg font-semibold">
                {t('favorites.artists')}
              </h2>
              <ul className="flex flex-wrap gap-2">
                {artists.map((a) => (
                  <li key={a.id}>
                    <Link
                      to={`/artist/${encodeURIComponent(a.id)}`}
                      className="inline-flex min-h-11 items-center rounded-full bg-[var(--color-surface-2)] px-4 text-sm hover:bg-[var(--color-surface-3)]"
                    >
                      {a.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      );
    }
  }

  return (
    <section className="flex flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">{t('favorites.title')}</h1>
      {body}
    </section>
  );
}
