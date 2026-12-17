import type { Track } from '@murimusic/core';
import { useT } from '@murimusic/i18n';
import { useQuery } from '@tanstack/react-query';
import { useState, useEffect, useRef } from 'react';
import { ErrorState } from '../components/error-state';
import { usePlayerView, useServices, useSession } from '../services';
import { activeLineIndex } from './active-line';

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function LyricsView({ track }: { readonly track: Track }) {
  const t = useT();
  const { catalog, player } = useServices();
  const session = useSession();
  const view = usePlayerView();
  const [following, setFollowing] = useState(true);
  const activeRef = useRef<HTMLButtonElement>(null);
  const query = useQuery({
    queryKey: ['lyrics', track.id],
    queryFn: ({ signal }) => catalog.lyrics(track, signal),
  });

  const lyrics = query.data?.ok === true ? query.data.value : null;
  const active = lyrics?.synced === true ? activeLineIndex(lyrics.lines, view.positionMs) : -1;

  useEffect(() => {
    if (!following) return;
    activeRef.current?.scrollIntoView({
      block: 'center',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [active, following]);

  if (query.isPending) return <p role="status">{t('common.loading')}</p>;
  if (query.data?.ok !== true) {
    return (
      <ErrorState
        error={query.data?.error ?? { kind: 'unknown' }}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (lyrics === null) {
    const offline = session.status === 'active' && session.offline;
    return (
      <p className="text-[var(--color-text-muted)]">
        {t(offline ? 'lyrics.offlineMissing' : 'lyrics.none')}
      </p>
    );
  }

  if (!lyrics.synced) {
    return (
      <div aria-label={t('lyrics.plain')} role="group" className="flex flex-col gap-2 text-lg">
        {lyrics.lines.map((line, index) => (
          <p key={`${String(index)}:${line.text}`}>{line.text}</p>
        ))}
      </div>
    );
  }

  return (
    <div
      onWheel={() => {
        setFollowing(false);
      }}
      onTouchMove={() => {
        setFollowing(false);
      }}
      onKeyDown={(e) => {
        if (['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown'].includes(e.key)) setFollowing(false);
      }}
      aria-label={t('lyrics.synced')}
      role="group"
      className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto"
    >
      {!following ? (
        <button
          className="sticky top-0 min-h-11 rounded-full bg-[var(--color-accent)] font-semibold text-[var(--color-on-accent)]"
          onClick={() => {
            setFollowing(true);
          }}
        >
          {t('lyrics.follow')}
        </button>
      ) : null}
      {lyrics.lines.map((line, index) => {
        const current = index === active;
        const start = line.startMs;
        return (
          <button
            key={`${String(index)}:${line.text}`}
            type="button"
            ref={current ? activeRef : undefined}
            aria-current={current ? 'true' : undefined}
            disabled={start === undefined}
            onClick={() => {
              if (start !== undefined) void player.seek(start);
            }}
            className={
              current
                ? 'rounded-md px-2 py-2 text-left text-xl font-bold text-[var(--color-text)]'
                : 'rounded-md px-2 py-2 text-left text-xl text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }
          >
            {line.text}
          </button>
        );
      })}
    </div>
  );
}
