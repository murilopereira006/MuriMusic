import { useT } from '@murimusic/i18n';
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/button';
import { useServices } from '../services';
import { SHORTCUT_HELP, SHORTCUT_SKIP_MS, shortcutFor } from './shortcuts';

/** Desktop keyboard control. Renders only the help dialog; the listener lives on the document. */
export function GlobalShortcuts() {
  const t = useT();
  const navigate = useNavigate();
  const { player } = useServices();
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const action = shortcutFor({
        key: event.key,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        target: {
          tag: target?.tagName ?? 'BODY',
          role: target?.getAttribute('role') ?? null,
          editable: target?.isContentEditable ?? false,
        },
      });
      if (action === null) return;
      event.preventDefault();
      const state = player.getView();
      switch (action) {
        case 'playPause':
          void player.toggle();
          break;
        case 'next':
          void player.next();
          break;
        case 'previous':
          void player.previous();
          break;
        case 'seekForward':
          void player.seek(
            Math.min(state.positionMs + SHORTCUT_SKIP_MS, state.durationMs ?? Infinity),
          );
          break;
        case 'seekBack':
          void player.seek(Math.max(0, state.positionMs - SHORTCUT_SKIP_MS));
          break;
        case 'shuffle':
          void player.setShuffle(!state.shuffle);
          break;
        case 'search':
          void navigate('/search');
          requestAnimationFrame(() => {
            document.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
          });
          break;
        case 'help':
          setHelpOpen(true);
          break;
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [navigate, player]);

  return (
    <Dialog.Root open={helpOpen} onOpenChange={setHelpOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl bg-[var(--color-surface-1)] p-5 shadow-xl">
          <Dialog.Title className="text-lg font-bold">{t('shortcuts.title')}</Dialog.Title>
          <Dialog.Description className="sr-only">{t('shortcuts.title')}</Dialog.Description>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {SHORTCUT_HELP.map((item) => (
              <div key={item.keys} className="contents">
                <dt>
                  <kbd className="rounded bg-[var(--color-surface-3)] px-2 py-0.5 font-mono">
                    {item.keys === 'Space' ? t('key.space') : item.keys}
                  </kbd>
                </dt>
                <dd>{t(item.labelKey)}</dd>
              </div>
            ))}
          </dl>
          <div className="flex justify-end">
            <Dialog.Close asChild>
              <Button variant="secondary">{t('shortcuts.close')}</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
