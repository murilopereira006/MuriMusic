import { useT } from '@murimusic/i18n';
import { Play } from 'lucide-react';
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

export function TrackRow({ track, coverUrl, onPlay, current = false, actions }: TrackRowProps) {
  const t = useT();
  return (
    <div
      className={cn(
        'flex min-h-14 items-center gap-3 rounded-md px-2 hover:bg-[var(--color-surface-1)]',
        current && 'bg-[var(--color-surface-1)]',
      )}
    >
      <button
        type="button"
        aria-label={t('track.play', { title: track.title })}
        onClick={onPlay}
        className="group relative size-11 shrink-0 overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"
      >
        <Cover src={coverUrl} alt="" />
        <span className="absolute inset-0 hidden place-items-center bg-black/50 text-white group-hover:grid group-focus-visible:grid">
          <Play aria-hidden="true" className="size-5" />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm font-medium', current && 'text-[var(--color-accent)]')}>
          {track.title}
        </p>
        <p className="truncate text-xs text-[var(--color-text-muted)]">
          {track.artist}
          {track.album === undefined ? '' : ` · ${track.album}`}
        </p>
      </div>
      <span className="text-xs tabular-nums text-[var(--color-text-muted)]">
        {formatDuration(track.durationMs)}
      </span>
      <FavoriteButton target="track" id={track.id} title={track.title} />
      <TrackActions track={track} />
      {actions}
    </div>
  );
}
