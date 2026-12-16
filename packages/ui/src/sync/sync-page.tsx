import { useT } from '@murimusic/i18n';
import { Button } from '../components/button';
import { errorKindMessageKey } from '../error-messages';
import { useServices, useSync } from '../services';
import type { SyncOpView } from './ports';

function useLabel() {
  const t = useT();
  return (op: SyncOpView): string => {
    if (op.kind === 'favorite') {
      return t(op.starred === false ? 'sync.kind.favorite.remove' : 'sync.kind.favorite.add', {
        target: op.target,
      });
    }
    return t(op.kind === 'scrobble' ? 'sync.kind.scrobble' : 'sync.kind.playlist', {
      target: op.target,
    });
  };
}

export function SyncPage() {
  const t = useT();
  const { sync } = useServices();
  const view = useSync();
  const labelOf = useLabel();
  const hasUncertain = view.ops.some((op) => op.state === 'uncertain');
  const hasConflict = view.ops.some((op) => op.state === 'conflict');

  return (
    <section className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{t('sync.title')}</h1>
        <Button variant="secondary" disabled={view.running} onClick={() => void sync.syncNow()}>
          {view.running ? t('sync.running') : t('sync.now')}
        </Button>
      </div>
      {view.halted === null ? null : <p role="note">{t(`sync.halted.${view.halted}`)}</p>}
      {hasUncertain ? <p className="text-sm">{t('sync.uncertainHelp')}</p> : null}
      {hasConflict ? <p className="text-sm">{t('sync.conflictHelp')}</p> : null}
      {view.ops.length === 0 ? (
        <p>{t('sync.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {view.ops.map((op) => {
            const label = labelOf(op);
            return (
              <li
                key={op.id}
                className="flex min-h-14 items-center gap-2 rounded-md px-2 hover:bg-[var(--color-surface-1)]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{label}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {t(`sync.state.${op.state}`)}
                  </p>
                  {op.state === 'failed' && op.error !== undefined ? (
                    <p className="text-xs text-[var(--color-danger)]">
                      {t(errorKindMessageKey(op.error))}
                    </p>
                  ) : null}
                </div>
                {op.state === 'failed' ? (
                  <Button
                    variant="secondary"
                    aria-label={t('sync.retry', { label })}
                    onClick={() => void sync.retry(op.id)}
                  >
                    {t('common.retry')}
                  </Button>
                ) : null}
                {op.state !== 'conflict' ? (
                  <Button
                    variant="ghost"
                    aria-label={t('sync.discard', { label })}
                    onClick={() => void sync.discard(op.id)}
                  >
                    {t('sync.discardShort')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
