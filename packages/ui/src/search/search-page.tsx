import { X, Search } from 'lucide-react';
import { IconButton } from '../components/icon-button';
import type { Album, Artist, Track } from '@murimusic/core';
import { useT } from '@murimusic/i18n';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { AlbumCard } from '../components/album-card';
import { ErrorState } from '../components/error-state';
import { TrackRow } from '../components/track-row';
import { VirtualList } from '../components/virtual-list';
import { useDebouncedValue } from '../lib/use-debounced-value';
import { useServices, useSession } from '../services';

const MIN_QUERY = 2;
const DEBOUNCE_MS = 300;

function Group({
  id,
  title,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section role="region" aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function SearchPage() {
  const t = useT();
  const { catalog, offline, player } = useServices();
  const session = useSession();
  const offlineMode = session.status === 'active' && session.offline;
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const historyKey = [
    'search-history',
    session.status === 'active' ? session.username : null,
    session.status === 'active' ? session.serverUrl : null,
  ];
  const recent = useQuery<string[]>({
    queryKey: historyKey,
    initialData: [],
    queryFn: () => [],
    enabled: false,
  });
  const query = useDebouncedValue(text.trim(), DEBOUNCE_MS);
  const searchable = text.trim() === query && Array.from(query).length >= MIN_QUERY;

  const remote = useQuery({
    queryKey: ['search', query],
    enabled: searchable && !offlineMode,
    queryFn: ({ signal }) => catalog.search(query, signal),
  });
  const genres = useQuery({
    queryKey: ['genres'],
    enabled: !offlineMode,
    queryFn: ({ signal }) => catalog.genres(signal),
  });

  let body: ReactNode;
  if (!searchable) {
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-[var(--color-text-muted)]">{t('search.hint')}</p>
        {genres.data?.ok === true && genres.data.value.length > 0 ? (
          <Group id="genres" title={t('search.genres')}>
            <div className="flex flex-wrap gap-2">
              {genres.data.value.map((genre) => (
                <Link
                  key={genre.name}
                  to={`/genre/${encodeURIComponent(genre.name)}`}
                  className="min-h-11 rounded-full bg-[var(--color-surface-2)] px-4 py-2.5 text-sm hover:bg-[var(--color-surface-3)]"
                >
                  {genre.name}
                </Link>
              ))}
            </div>
          </Group>
        ) : null}
      </div>
    );
  } else if (offlineMode) {
    body = <SongResults query={query} songs={offline.searchTracks(query)} />;
  } else if (remote.isPending) {
    body = <p role="status">{t('common.loading')}</p>;
  } else if (remote.data?.ok === false) {
    body = <ErrorState error={remote.data.error} onRetry={() => void remote.refetch()} />;
  } else if (remote.data?.ok === true) {
    const { artists, albums, songs } = remote.data.value;
    const empty = artists.items.length + albums.items.length + songs.items.length === 0;
    body = empty ? (
      <p>{t('search.noResults', { query })}</p>
    ) : (
      <div className="flex flex-col gap-6">
        {artists.items.length > 0 ? (
          <Group id="artists" title={t('search.artists')}>
            <ArtistLinks artists={artists.items} />
          </Group>
        ) : null}
        {albums.items.length > 0 ? (
          <Group id="albums" title={t('search.albums')}>
            <div className="flex gap-2 overflow-x-auto pb-2">
              {albums.items.map((a: Album) => (
                <AlbumCard
                  key={a.id}
                  id={a.id}
                  name={a.name}
                  artist={a.artist}
                  coverUrl={catalog.coverUrl(a.coverArt, 300)}
                />
              ))}
            </div>
          </Group>
        ) : null}
        {songs.items.length > 0 ? (
          <Group id="songs" title={t('search.songs')}>
            <VirtualList
              label={t('search.songs')}
              items={songs.items}
              rowHeight={60}
              getKey={(song) => song.id}
              renderRow={(song: Track, index) => (
                <TrackRow
                  track={song}
                  coverUrl={catalog.coverUrl(song.coverArt, 100)}
                  onPlay={() => void player.playTracks(songs.items, index)}
                />
              )}
            />
          </Group>
        ) : null}
      </div>
    );
  } else {
    body = null;
  }

  return (
    <section className="flex flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">{t('search.title')}</h1>
      {offlineMode ? (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {t('search.offlineNote')}
        </p>
      ) : null}
      <div className="relative flex max-w-2xl items-center">
        <Search className="absolute left-4" size={20} aria-hidden="true" />
        <input
          type="search"
          ref={field}
          onKeyDown={(event) => {
            const term = text.trim();
            if (
              event.key === 'Enter' &&
              !event.nativeEvent.isComposing &&
              term.length >= MIN_QUERY
            ) {
              client.setQueryData(
                historyKey,
                [term, ...recent.data.filter((item) => item !== term)].slice(0, 6),
              );
            }
          }}
          aria-label={t('search.label')}
          placeholder={t('search.placeholder')}
          value={text}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setText(event.target.value);
          }}
          className="min-h-12 min-w-0 flex-1 rounded-full border border-[var(--control-edge)] bg-[var(--color-surface-2)] px-12 text-base focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"
        />
        {text ? (
          <IconButton
            className="absolute right-1"
            label={t('search.clear')}
            icon={<X aria-hidden="true" />}
            onClick={() => {
              setText('');
              field.current?.focus();
            }}
          />
        ) : null}
      </div>
      {!text && recent.data.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {recent.data.map((term) => (
            <button
              key={term}
              className="min-h-11 max-w-full truncate rounded-full bg-[var(--color-surface-2)] px-4"
              onClick={() => {
                setText(term);
                field.current?.focus();
              }}
            >
              {term}
            </button>
          ))}
          <IconButton
            label={t('search.clear')}
            icon={<X aria-hidden="true" />}
            onClick={() => client.setQueryData(historyKey, [])}
          />
        </div>
      ) : null}
      {body}
    </section>
  );
}

function ArtistLinks({ artists }: { readonly artists: readonly Artist[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {artists.map((artist) => (
        <li key={artist.id}>
          <Link
            to={`/artist/${encodeURIComponent(artist.id)}`}
            className="inline-flex min-h-11 items-center rounded-full bg-[var(--color-surface-2)] px-4 text-sm hover:bg-[var(--color-surface-3)]"
          >
            {artist.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SongResults({
  query,
  songs,
}: {
  readonly query: string;
  readonly songs: readonly Track[];
}) {
  const t = useT();
  const { catalog, player } = useServices();
  if (songs.length === 0) return <p>{t('search.noResults', { query })}</p>;
  return (
    <VirtualList
      label={t('search.songs')}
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
  );
}
