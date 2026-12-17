import { VolumeControl } from './volume-control';
import { SeekBar } from './seek-bar';
import { useT } from '@murimusic/i18n';
import { ListMusic, Mic2 } from 'lucide-react';
import { Link } from 'react-router';
import { Cover } from '../components/cover';
import { FavoriteButton } from '../library/favorite-button';
import { usePlayerView, useServices } from '../services';
import { currentEntry } from './current';
import { TransportControls } from './transport-controls';

/** Persistent bar above the navigation. It only mirrors native playback state. */
export function MiniPlayer() {
  const t = useT();
  const { catalog } = useServices();
  const view = usePlayerView();
  const entry = currentEntry(view);
  if (entry === null) return null;
  const { track } = entry;
  const progress =
    view.durationMs === null || view.durationMs === 0
      ? 0
      : (view.positionMs / view.durationMs) * 100;
  return (
    <section
      role="region"
      aria-label={t('player.region')}
      className="transport relative flex md:grid md:grid-cols-[1fr_minmax(17rem,2fr)_1fr] md:bg-transparent items-center gap-2 border-t border-[var(--color-surface-2)] bg-[var(--color-surface-1)] px-3 py-2"
    >
      <div className="flex min-w-0 flex-1 items-center">
        <Link
          to="/player"
          aria-label={t('player.open')}
          className="flex min-w-0 flex-1 items-center gap-3 focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"
        >
          <div className="size-11 shrink-0">
            <Cover src={catalog.coverUrl(track.coverArt, 100)} alt="" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{track.title}</p>
            <p className="truncate text-xs text-[var(--color-text-muted)]">{track.artist}</p>
          </div>
        </Link>

        <FavoriteButton target="track" id={track.id} title={track.title} />
      </div>
      <div className="min-w-0">
        <TransportControls />
        <div className="hidden md:block">
          <SeekBar key={entry.entryId} />
        </div>
      </div>
      <div className="flex justify-end">
        <Link
          aria-label={t('player.lyrics')}
          to="/player?lyrics=1"
          className="hidden size-11 place-items-center rounded-full hover:bg-[var(--hover)] md:grid"
        >
          <Mic2 size={20} aria-hidden="true" />
        </Link>
        <Link
          aria-label={t('queue.open')}
          to="/queue"
          className="grid size-11 place-items-center rounded-full hover:bg-[var(--hover)]"
        >
          <ListMusic aria-hidden="true" />
        </Link>
        <VolumeControl />
      </div>
      <div
        aria-hidden="true"
        className="md:hidden absolute inset-x-0 top-0 h-0.5 bg-[var(--color-surface-3)]"
      >
        <div
          className="h-full bg-[var(--color-accent)]"
          style={{ width: `${String(Math.min(100, progress))}%` }}
        />
      </div>
    </section>
  );
}
