import { useT } from '@murimusic/i18n';
import { SkipForward } from 'lucide-react';
import { Link } from 'react-router';
import { Cover } from '../components/cover';
import { IconButton } from '../components/icon-button';
import { usePlayerView, useServices } from '../services';
import { currentEntry } from './current';
import { PlayPauseButton } from './transport-controls';

/** Persistent bar above the navigation. It only mirrors native playback state. */
export function MiniPlayer() {
  const t = useT();
  const { catalog, player } = useServices();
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
      className="relative flex items-center gap-2 border-t border-[var(--color-surface-2)] bg-[var(--color-surface-1)] px-3 py-2"
    >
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
      <PlayPauseButton />
      <IconButton
        label={t('player.next')}
        icon={<SkipForward aria-hidden="true" className="size-5" />}
        onClick={() => void player.next()}
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-0.5 bg-[var(--color-surface-3)]"
      >
        <div
          className="h-full bg-[var(--color-accent)]"
          style={{ width: `${String(Math.min(100, progress))}%` }}
        />
      </div>
    </section>
  );
}
