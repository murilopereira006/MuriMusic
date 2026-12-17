import type { QueueEntry } from '@murimusic/core';
import { useT } from '@murimusic/i18n';
import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Cover } from '../components/cover';
import { IconButton } from '../components/icon-button';
import { usePlayerView, useServices } from '../services';

export function QueuePage() {
  const t = useT();
  const { player, catalog } = useServices();
  const view = usePlayerView();
  const [confirmClear, setConfirmClear] = useState(false);

  const currentIndex = view.queue.findIndex((e) => e.entryId === view.currentEntryId);
  const last = view.queue.length - 1;

  const row = (entry: QueueEntry, index: number) => {
    const { track } = entry;
    const isCurrent = index === currentIndex;
    return (
      <li
        key={entry.entryId}
        aria-current={isCurrent ? 'true' : undefined}
        className="flex min-h-14 items-center gap-2 rounded-md px-2 aria-current:bg-[var(--color-surface-2)] hover:bg-[var(--hover)]"
      >
        <button
          type="button"
          aria-label={t('queue.jump', { title: track.title })}
          onClick={() => void player.jumpTo(entry.entryId)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"
        >
          <div className="size-10 shrink-0">
            <Cover src={catalog.coverUrl(track.coverArt, 100)} alt="" />
          </div>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{track.title}</span>
            <span className="block truncate text-xs text-[var(--color-text-muted)]">
              {track.artist}
            </span>
          </span>
        </button>
        {index > 0 ? (
          <IconButton
            label={t('queue.moveUp', { title: track.title })}
            icon={<ArrowUp aria-hidden="true" className="size-5" />}
            onClick={() => void player.moveEntry(entry.entryId, index - 1)}
          />
        ) : null}
        <IconButton
          label={t('queue.moveDown', { title: track.title })}
          disabled={index === last}
          icon={<ArrowDown aria-hidden="true" className="size-5" />}
          onClick={() => void player.moveEntry(entry.entryId, index + 1)}
        />
        <IconButton
          label={t('queue.remove', { title: track.title })}
          icon={<X aria-hidden="true" className="size-5" />}
          onClick={() => void player.removeEntry(entry.entryId)}
        />
      </li>
    );
  };

  if (view.queue.length === 0) {
    return (
      <section className="flex flex-col gap-4 p-4">
        <h1 className="text-2xl font-bold">{t('queue.title')}</h1>
        <p>{t('queue.empty')}</p>
      </section>
    );
  }

  const current = currentIndex >= 0 ? view.queue[currentIndex] : undefined;
  const indexed = view.queue.map((entry, index) => ({ entry, index }));
  const upcoming = indexed.slice(currentIndex + 1);
  const previous = indexed.slice(0, Math.max(0, currentIndex));

  return (
    <section className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('queue.title')}</h1>
        <Button
          variant="ghost"
          onClick={() => {
            setConfirmClear(true);
          }}
        >
          <Trash2 aria-hidden="true" className="size-4" />
          {t('queue.clear')}
        </Button>
      </div>
      {current === undefined ? null : (
        <section role="region" aria-labelledby="q-now">
          <h2 id="q-now" className="mb-1 text-sm font-semibold text-[var(--color-text-muted)]">
            {t('queue.nowPlaying')}
          </h2>
          <ul>{row(current, currentIndex)}</ul>
        </section>
      )}
      {upcoming.length === 0 ? null : (
        <section role="region" aria-labelledby="q-next">
          <h2 id="q-next" className="mb-1 text-sm font-semibold text-[var(--color-text-muted)]">
            {t('queue.upNext')}
          </h2>
          <ul>{upcoming.map(({ entry, index }) => row(entry, index))}</ul>
        </section>
      )}
      {previous.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold">{t('queue.previous')}</h2>
          <ul>{previous.map(({ entry, index }) => row(entry, index))}</ul>
        </section>
      ) : null}
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={t('queue.clear')}
        description={t('queue.empty')}
        confirmLabel={t('queue.clear')}
        cancelLabel={t('common.cancel')}
        destructive
        onConfirm={() => void player.clear()}
      />
    </section>
  );
}
