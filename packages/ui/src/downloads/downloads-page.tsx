import { VirtualList } from '../components/virtual-list';
import { TrackRow } from '../components/track-row';
import type { DownloadJobView } from './ports';
import { useT, type MessageKey } from '@murimusic/i18n';
import { Pause, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { Quality } from '@murimusic/core';
import { Button } from '../components/button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { IconButton } from '../components/icon-button';
import { RadioGroup } from '../components/radio-group';
import { Switch } from '../components/switch';
import { errorKindMessageKey } from '../error-messages';
import { sizeParts } from '../lib/format';
import { useDownloads, useServices } from '../services';

function useSize() {
  const t = useT();
  return (bytes: number): string => {
    const { unit, value } = sizeParts(bytes);
    return t(`size.${unit}`, { value });
  };
}

function JobRow({ job }: { readonly job: DownloadJobView }) {
  const t = useT();
  const { downloads } = useServices();
  return (
    <li
      aria-label={job.title}
      className="flex min-h-14 items-center gap-2 rounded-md px-2 hover:bg-[var(--color-surface-1)]"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{job.title}</p>
        <p className="truncate text-xs text-[var(--color-text-muted)]">
          {t(`downloads.state.${job.state}`)}
        </p>
        {job.state === 'failed' && job.error !== undefined ? (
          <p className="text-xs text-[var(--color-danger)]">{t(errorKindMessageKey(job.error))}</p>
        ) : null}
      </div>
      {job.state === 'running' || job.state === 'queued' ? (
        <IconButton
          label={t('downloads.pause', { title: job.title })}
          icon={<Pause aria-hidden="true" className="size-5" />}
          onClick={() => void downloads.pause(job.id)}
        />
      ) : null}
      {job.state === 'paused' ? (
        <IconButton
          label={t('downloads.resume', { title: job.title })}
          icon={<Play aria-hidden="true" className="size-5" />}
          onClick={() => void downloads.resume(job.id)}
        />
      ) : null}
      {job.state === 'failed' ? (
        <IconButton
          label={t('downloads.retry', { title: job.title })}
          icon={<RotateCcw aria-hidden="true" className="size-5" />}
          onClick={() => void downloads.retry(job.id)}
        />
      ) : null}
      <IconButton
        label={t('downloads.cancel', { title: job.title })}
        icon={<X aria-hidden="true" className="size-5" />}
        onClick={() => void downloads.cancel(job.id)}
      />
    </li>
  );
}

export function DownloadsPage() {
  const t = useT();
  const { downloads, player, catalog } = useServices();
  const view = useDownloads();
  const tracks = view.tracks ?? [];
  const size = useSize();
  const [confirmClear, setConfirmClear] = useState(false);

  const qualityOptions: readonly { value: Quality; label: string }[] = (
    ['economical', 'normal', 'high'] as const
  ).map((value) => ({ value, label: t(`downloads.quality.${value}` as MessageKey) }));

  return (
    <section className="flex max-w-4xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-bold">{t('downloads.title')}</h1>
      {tracks.length > 0 ? (
        <VirtualList
          items={tracks}
          label={t('home.downloaded')}
          rowHeight={60}
          getKey={(track) => track.id}
          renderRow={(track, index) => (
            <TrackRow
              track={track}
              coverUrl={catalog.coverUrl(track.coverArt, 100)}
              onPlay={() => void player.playTracks(tracks, index)}
            />
          )}
        />
      ) : null}

      <RadioGroup
        legend={t('downloads.quality')}
        value={view.quality}
        options={qualityOptions}
        onValueChange={(quality) => {
          downloads.setQuality(quality);
        }}
      />
      <Switch
        label={t('downloads.wifiOnly')}
        checked={view.wifiOnly}
        onCheckedChange={(value) => {
          downloads.setWifiOnly(value);
        }}
      />

      <section role="region" aria-labelledby="storage" className="flex flex-col gap-2">
        <h2 id="storage" className="text-lg font-semibold">
          {t('downloads.storage')}
        </h2>
        <p>{t('downloads.pinned', { size: size(view.usage.pinnedBytes) })}</p>
        <p>
          {t('downloads.cached', {
            size: size(view.usage.cachedBytes),
            budget: size(view.cacheBudgetBytes),
          })}
        </p>
        <div>
          <Button
            variant="secondary"
            onClick={() => {
              setConfirmClear(true);
            }}
          >
            <Trash2 aria-hidden="true" className="size-4" />
            {t('downloads.clearCache')}
          </Button>
        </div>
      </section>

      <section role="region" aria-labelledby="queue" className="flex flex-col gap-1">
        <h2 id="queue" className="text-lg font-semibold">
          {t('downloads.queue')}
        </h2>
        {view.jobs.length === 0 ? (
          <p>{t('downloads.empty')}</p>
        ) : (
          <ul>
            {view.jobs.map((job) => (
              <JobRow key={job.id} job={job} />
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={t('downloads.clearTitle')}
        description={t('downloads.clearBody')}
        confirmLabel={t('downloads.clearCache')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => void downloads.clearCache()}
      />
    </section>
  );
}
