import { useT } from '@murimusic/i18n';
import { ListMusic } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button';
import { Cover } from '../components/cover';
import { Slider } from '../components/slider';
import { formatDuration } from '../lib/format';
import { FavoriteButton } from '../library/favorite-button';
import { usePlayerView, useServices } from '../services';
import { LyricsView } from '../lyrics/lyrics-view';
import { currentEntry } from './current';
import { TransportControls } from './transport-controls';

export function PlayerPage() {
  const t = useT();
  const { catalog, player } = useServices();
  const view = usePlayerView();
  const [dragging, setDragging] = useState<number | null>(null);
  const [showLyrics, setShowLyrics] = useState(false);
  const entry = currentEntry(view);

  if (entry === null) {
    return (
      <section className="flex flex-col items-center gap-4 p-8 text-center">
        <h1 className="text-2xl font-bold">{t('player.title')}</h1>
        <p>{t('player.nothing')}</p>
      </section>
    );
  }
  const { track } = entry;
  const durationMs = view.durationMs ?? track.durationMs ?? 0;
  const positionMs = dragging ?? view.positionMs;
  const loading = view.status === 'buffering' || view.status === 'loading';

  return (
    <article className="mx-auto flex max-w-xl flex-col gap-6 p-4">
      <div className="mx-auto w-full max-w-sm">
        <Cover src={catalog.coverUrl(track.coverArt, 800)} alt={track.album ?? track.title} />
      </div>
      <header className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold">{track.title}</h1>
          <p className="truncate text-[var(--color-text-muted)]">
            {track.artistId === undefined ? (
              track.artist
            ) : (
              <Link
                to={`/artist/${encodeURIComponent(track.artistId)}`}
                className="hover:underline"
              >
                {track.artist}
              </Link>
            )}
            {track.album === undefined ? null : ` · ${track.album}`}
          </p>
        </div>
        <FavoriteButton target="track" id={track.id} title={track.title} />
      </header>

      {view.status === 'error' ? (
        <div role="alert" className="flex items-center gap-3 text-sm">
          <p>{t('player.error')}</p>
          <Button variant="secondary" onClick={() => void player.toggle()}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {loading ? (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {t('player.buffering')}
        </p>
      ) : null}

      <div className="flex flex-col gap-1">
        <Slider
          label={t('player.seek')}
          value={Math.floor(positionMs / 1000)}
          max={Math.floor(durationMs / 1000)}
          disabled={durationMs === 0}
          onValueChange={(seconds) => {
            setDragging(seconds * 1000);
          }}
          onValueCommit={(seconds) => {
            setDragging(null);
            void player.seek(seconds * 1000);
          }}
        />
        <div className="flex justify-between text-xs tabular-nums text-[var(--color-text-muted)]">
          <span>{formatDuration(positionMs)}</span>
          <span>{formatDuration(durationMs)}</span>
        </div>
      </div>

      <TransportControls />
      <Button
        variant="secondary"
        aria-expanded={showLyrics}
        onClick={() => {
          setShowLyrics((v) => !v);
        }}
      >
        {t(showLyrics ? 'lyrics.hide' : 'lyrics.show')}
      </Button>
      {showLyrics ? <LyricsView track={track} /> : null}
      <Link
        to="/queue"
        className="mx-auto inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold hover:bg-[var(--color-surface-2)]"
      >
        <ListMusic aria-hidden="true" className="size-5" />
        {t('queue.open')}
      </Link>
    </article>
  );
}
