import { useT } from '@murimusic/i18n';
import { CloudOff, RefreshCw } from 'lucide-react';
import { Link } from 'react-router';
import { useSession, useSync } from '../services';

/** Thin bar under the top edge: offline mode and unsynced changes, hidden when there is nothing to say. */
export function SyncStatus() {
  const t = useT();
  const session = useSession();
  const sync = useSync();
  if (session.status !== 'active') return null;
  const count = sync.ops.length;
  if (!session.offline && count === 0) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-[var(--color-surface-2)] px-4 py-2 text-sm"
    >
      {session.offline ? (
        <span className="flex items-center gap-2">
          <CloudOff aria-hidden="true" className="size-4" />
          {t('sync.offlineBanner')}
        </span>
      ) : null}
      {count > 0 ? (
        <span className="flex items-center gap-2">
          <RefreshCw aria-hidden="true" className="size-4" />
          {t('sync.pendingBanner', { count })}
        </span>
      ) : null}
      {count > 0 ? (
        <Link to="/sync" className="font-semibold underline">
          {t('sync.open')}
        </Link>
      ) : null}
    </div>
  );
}
