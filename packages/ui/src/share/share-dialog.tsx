import { useT } from '@murimusic/i18n';
import * as Dialog from '@radix-ui/react-dialog';
import { Copy, Share2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/button';
import { RadioGroup } from '../components/radio-group';
import { errorMessageKey } from '../error-messages';
import { useServices, useSession } from '../services';
import type { CreatedShare } from './ports';

const DAY_MS = 24 * 60 * 60 * 1000;
type Days = '1' | '7' | '30';

export interface ShareDialogProps {
  /** Ids of albums, songs or a playlist. */
  readonly ids: readonly string[];
  /** Name shown to the recipient and in the native share sheet. */
  readonly title: string;
}

/** Creating a link publishes content: always an explicit, visible step with a visible expiry. */
export function ShareDialog({ ids, title }: ShareDialogProps) {
  const t = useT();
  const { share, system } = useServices();
  const session = useSession();
  const allowed = session.status === 'active' && session.permissions.share;
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<Days>('7');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedShare | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);

  const create = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await share.create({
      ids,
      description: title,
      expiresAtMs: Date.now() + Number(days) * DAY_MS,
    });
    setBusy(false);
    if (result.ok) setCreated(result.value);
    else setError(t(errorMessageKey(result.error)));
  };

  const copy = async (url: string): Promise<void> => {
    setCopied((await system.copy(url)) ? 'ok' : 'failed');
  };

  const onOpenChange = (next: boolean): void => {
    setOpen(next);
    if (!next) {
      setCreated(null);
      setError(null);
      setCopied(null);
    }
  };

  return (
    <>
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Trigger asChild>
          <Button variant="secondary" disabled={!allowed}>
            <Share2 aria-hidden="true" className="size-4" />
            {t('share.open')}
          </Button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex w-[min(92vw,28rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl bg-[var(--color-surface-1)] p-5 shadow-xl">
            <Dialog.Title className="text-lg font-bold">{t('share.title')}</Dialog.Title>
            <Dialog.Description className="text-sm text-[var(--color-text-muted)]">
              {title}
            </Dialog.Description>

            {created === null ? (
              <>
                <RadioGroup
                  legend={t('share.expiry')}
                  value={days}
                  onValueChange={setDays}
                  options={[
                    { value: '1', label: t('share.expiry.1') },
                    { value: '7', label: t('share.expiry.7') },
                    { value: '30', label: t('share.expiry.30') },
                  ]}
                />
                <p className="text-sm">{t('share.warning')}</p>
                {error === null ? null : (
                  <p role="alert" className="text-sm text-[var(--color-danger)]">
                    {error}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Dialog.Close asChild>
                    <Button variant="ghost">{t('common.cancel')}</Button>
                  </Dialog.Close>
                  <Button disabled={busy} onClick={() => void create()}>
                    {t('share.create')}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm">{t('share.created')}</p>
                <label className="flex flex-col gap-1 text-sm font-medium">
                  {t('share.link')}
                  <input
                    readOnly
                    value={created.url}
                    onFocus={(event) => {
                      event.currentTarget.select();
                    }}
                    className="min-h-11 rounded-md border border-[var(--color-surface-3)] bg-[var(--color-surface-2)] px-3 font-normal"
                  />
                </label>
                {created.expiresAtMs === undefined ? null : (
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {t('share.expiresOn', {
                      date: new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(
                        created.expiresAtMs,
                      ),
                    })}
                  </p>
                )}
                {copied === null ? null : (
                  <p role="status" className="text-sm">
                    {t(copied === 'ok' ? 'share.copied' : 'share.copyFailed')}
                  </p>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" onClick={() => void copy(created.url)}>
                    <Copy aria-hidden="true" className="size-4" />
                    {t('share.copy')}
                  </Button>
                  {system.canShare ? (
                    <Button onClick={() => void system.share(created.url, title)}>
                      {t('share.native')}
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {allowed ? null : (
        <p className="text-sm text-[var(--color-text-muted)]">{t('share.noPermission')}</p>
      )}
    </>
  );
}
