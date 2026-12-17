import { Cover } from '../components/cover';
import { ArtistCard } from '../components/artist-card';
import { useT } from '@murimusic/i18n';
import { useQuery } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import type { Album } from '@murimusic/core';
import { AlbumCard } from '../components/album-card';
import { Button } from '../components/button';
import { ErrorState } from '../components/error-state';
import { RadioGroup } from '../components/radio-group';
import { Skeleton } from '../components/skeleton';
import { TrackRow } from '../components/track-row';
import { useServices } from '../services';

type Sort = 'year' | 'name';

export function sortAlbums(albums: readonly Album[], sort: Sort): Album[] {
  const copy = [...albums];
  if (sort === 'name') return copy.sort((a, b) => a.name.localeCompare(b.name));
  return copy.sort((a, b) => {
    if (a.year === undefined && b.year === undefined) return a.name.localeCompare(b.name);
    if (a.year === undefined) return 1;
    if (b.year === undefined) return -1;
    return b.year - a.year || a.name.localeCompare(b.name);
  });
}

export function ArtistPage() {
  const { id = '' } = useParams();
  const t = useT();
  const { catalog, player } = useServices();
  const [sort, setSort] = useState<Sort>('year');
  const detail = useQuery({
    queryKey: ['artist', id],
    queryFn: ({ signal }) => catalog.artist(id, signal),
  });
  const name = detail.data?.ok === true ? detail.data.value.artist.name : null;
  const info = useQuery({
    queryKey: ['artist-info', id],
    enabled: name !== null,
    queryFn: ({ signal }) => catalog.artistInfo(id, signal),
  });
  const top = useQuery({
    queryKey: ['artist-top', name],
    enabled: name !== null,
    queryFn: ({ signal }) => catalog.topSongs(name ?? '', signal),
  });

  if (detail.isPending) return <Skeleton className="m-4 h-48" />;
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
  const { artist, albums } = detail.data.value;
  const topSongs = top.data?.ok === true ? top.data.value : [];
  const biography = info.data?.ok === true ? info.data.value.biography : '';
  const similar = info.data?.ok === true ? info.data.value.similarArtists : [];

  return (
    <article className="flex flex-col gap-8 p-4">
      <header className="flex flex-wrap items-center gap-6">
        <div className="w-40">
          <Cover src={catalog.coverUrl(artist.coverArt, 400)} alt="" className="rounded-full" />
        </div>
        <h1 className="text-3xl font-bold">{artist.name}</h1>
      </header>

      {topSongs.length > 0 ? (
        <section role="region" aria-labelledby="top" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 id="top" className="text-lg font-semibold">
              {t('artist.top')}
            </h2>
            <Button variant="secondary" onClick={() => void player.playTracks(topSongs, 0)}>
              <Play aria-hidden="true" className="size-4" />
              {t('artist.playTop')}
            </Button>
          </div>
          {topSongs.slice(0, 5).map((song, index) => (
            <TrackRow
              key={song.id}
              track={song}
              coverUrl={catalog.coverUrl(song.coverArt, 100)}
              onPlay={() => void player.playTracks(topSongs, index)}
            />
          ))}
        </section>
      ) : null}

      <section role="region" aria-labelledby="albums" className="flex flex-col gap-3">
        <h2 id="albums" className="text-lg font-semibold">
          {t('artist.albums')}
        </h2>
        <RadioGroup
          legend={t('artist.sort')}
          value={sort}
          onValueChange={setSort}
          options={[
            { value: 'year', label: t('artist.sortYear') },
            { value: 'name', label: t('artist.sortName') },
          ]}
        />
        {albums.length === 0 ? (
          <p>{t('artist.noAlbums')}</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
            {sortAlbums(albums, sort).map((album) => (
              <AlbumCard
                key={album.id}
                id={album.id}
                name={album.name}
                artist={album.artist}
                coverUrl={catalog.coverUrl(album.coverArt, 300)}
              />
            ))}
          </div>
        )}
      </section>

      {biography === '' ? null : (
        <section role="region" aria-labelledby="about" className="flex flex-col gap-2">
          <h2 id="about" className="text-lg font-semibold">
            {t('artist.about')}
          </h2>
          <p className="max-w-prose whitespace-pre-line text-sm text-[var(--color-text-muted)]">
            {biography}
          </p>
        </section>
      )}

      {similar.length > 0 ? (
        <section role="region" aria-labelledby="similar" className="flex flex-col gap-2">
          <h2 id="similar" className="text-lg font-semibold">
            {t('artist.similar')}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {similar.map((other) => (
              <li key={other.id}>
                <ArtistCard artist={other} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
