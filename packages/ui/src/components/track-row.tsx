import { useSyncExternalStore } from 'react';
import { useServices } from '../services';
import { useT } from '@murimusic/i18n';
import { AudioLines, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Track } from '@murimusic/core';
import { cn } from '../cn';
import { formatDuration } from '../lib/format';
import { FavoriteButton } from '../library/favorite-button';
import { TrackActions } from '../library/track-actions';
import { Cover } from './cover';

export interface TrackRowProps {
  readonly track: Track;
  readonly coverUrl?: string | undefined;
  readonly onPlay: () => void;
  readonly current?: boolean;
  /** Extra controls (favorite, menu…). */
  readonly actions?: ReactNode;
}

export function TrackRow({
  track,
  coverUrl,
  onPlay,
  current: selected = false,
  actions,
}: TrackRowProps) {
  const t = useT();
  const { player } = useServices();
  const entry = useSyncExternalStore(
    (cb) => player.subscribe(cb),
    () => player.getView().currentEntryId,
  );
  const current =
    selected ||
    (entry !== null &&
      player.getView().queue.some((e) => e.entryId === entry && e.track.id === track.id));
  return (
    <div
      aria-current={current ? 'true' : undefined}
      className={cn(
        'track-line flex min-h-14 items-center gap-1 rounded-md px-1 hover:bg-[var(--hover)] sm:gap-3 sm:px-2',
        current && 'bg-[var(--color-surface-2)]',
      )}
    >
      <button
        type="button"
        aria-label={t('track.play', { title: track.title })}
        onClick={onPlay}
        className="group relative size-11 shrink-0 overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"
      >
        <Cover src={coverUrl} alt="" />
        <span className="absolute inset-0 grid place-items-center bg-black/50 text-white group-hover:grid group-focus-visible:grid">
          {current ? (
            <AudioLines aria-hidden="true" className="size-5" />
          ) : (
            <Play aria-hidden="true" className="size-5" />
          )}
        </span>
      </button>
      <div onDoubleClick={onPlay} className="min-w-0 flex-1 select-none">
        <p className={cn('truncate text-sm font-medium', current && 'text-[var(--color-accent)]')}>
          {track.title}
        </p>
        <p className="truncate text-xs text-[var(--color-text-muted)]">
          {track.artist}
          {track.album === undefined ? '' : ` · ${track.album}`}
        </p>
      </div>
      <span className="hidden sm:inline text-xs tabular-nums text-[var(--color-text-muted)]">
        {formatDuration(track.durationMs)}
      </span>
      <FavoriteButton target="track" id={track.id} title={track.title} />
      <TrackActions track={track} />
      {actions}
    </div>
  );
}
