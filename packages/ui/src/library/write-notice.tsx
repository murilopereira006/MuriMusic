import type { AppError } from '@murimusic/core';
import { useT } from '@murimusic/i18n';
import { errorMessageKey } from '../error-messages';
import type { WriteOutcome } from './ports';

export type WriteResult =
  | { readonly kind: 'outcome'; readonly outcome: WriteOutcome }
  | { readonly kind: 'error'; readonly error: AppError };

/** Tells the user what happened to a write without ever hiding an uncertain result. */
export function WriteNotice({ result }: { readonly result: WriteResult | null }) {
  const t = useT();
  if (result === null) return null;
  if (result.kind === 'error') {
    return (
      <p role="alert" className="text-sm text-[var(--color-danger)]">
        {t(errorMessageKey(result.error))}
      </p>
    );
  }
  switch (result.outcome.status) {
    case 'queued':
      return (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {t('playlist.queued')}
        </p>
      );
    case 'uncertain':
      return (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {t('playlist.uncertain')}
        </p>
      );
    case 'not_applied':
      return (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {t('playlist.notApplied')}
        </p>
      );
    case 'applied':
      return null;
  }
}
