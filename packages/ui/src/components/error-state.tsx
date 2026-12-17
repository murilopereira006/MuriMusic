import type { AppError } from '@murimusic/core';
import { useT } from '@murimusic/i18n';
import { errorMessageKey } from '../error-messages';
import { Button } from './button';

export function ErrorState({
  error,
  onRetry,
}: {
  readonly error: AppError;
  readonly onRetry?: () => void;
}) {
  const t = useT();
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 border-l-2 border-[var(--color-danger)] px-4 py-2 text-sm"
    >
      <p>{t(errorMessageKey(error))}</p>
      {onRetry === undefined ? null : (
        <Button variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}
