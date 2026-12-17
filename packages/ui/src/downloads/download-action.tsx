import type { CollectionRef } from './ports';
import { useT } from '@murimusic/i18n';
import { Download, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Track } from '@murimusic/core';
import { Button } from '../components/button';
import { collectionId } from '../downloads/ports';
import { errorMessageKey } from '../error-messages';
import { useDownloads, useServices, useSession } from '../services';
export function DownloadAction({
  collection: ref,
  tracks,
}: {
  readonly collection: CollectionRef;
  readonly tracks: readonly Track[];
}) {
  const t = useT();
  const { downloads } = useServices();
  const session = useSession();
  const view = useDownloads();
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const progress = view.collections[collectionId(ref)];
  const canDownload = session.status === 'active' && session.permissions.download;
  const startDownload = async (): Promise<void> => {
    setDownloadError(null);
    const result = await downloads.download(ref, tracks);
    if (!result.ok) setDownloadError(t(errorMessageKey(result.error)));
  };
  return (
    <>
      {progress === undefined ? (
        <Button
          variant="secondary"
          disabled={!canDownload || tracks.length === 0}
          onClick={() => void startDownload()}
        >
          <Download aria-hidden="true" className="size-4" />
          {t('album.download')}
        </Button>
      ) : (
        <Button variant="ghost" onClick={() => void downloads.remove(ref)}>
          <Trash2 aria-hidden="true" className="size-4" />
          {t('album.removeDownload')}
        </Button>
      )}
      {progress === undefined ? null : (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {progress.total > 0 && progress.downloaded >= progress.total
            ? t('album.downloaded')
            : t('album.downloadProgress', {
                downloaded: progress.downloaded,
                total: progress.total,
              })}
        </p>
      )}
      {!canDownload && progress === undefined ? (
        <p className="text-sm text-[var(--color-text-muted)]">{t('album.noPermission')}</p>
      ) : null}
      {downloadError === null ? null : (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {downloadError}
        </p>
      )}
    </>
  );
}
