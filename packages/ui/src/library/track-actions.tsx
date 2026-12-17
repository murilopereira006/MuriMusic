import { DownloadAction } from '../downloads/download-action';
import { canEditPlaylist, type AppError, type Track } from '@murimusic/core';
import { useT } from '@murimusic/i18n';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListEnd, ListPlus, ListStart, MoreVertical, Radio } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '../components/button';
import { IconButton } from '../components/icon-button';
import { errorMessageKey } from '../error-messages';
import { useServices, useSession } from '../services';

type Notice = { readonly kind: 'info' | 'error'; readonly text: string } | null;

function ActionButton({
  icon,
  onClick,
  children,
}: {
  readonly icon: ReactNode;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Button variant="ghost" className="w-full justify-start" onClick={onClick}>
      {icon}
      {children}
    </Button>
  );
}

/** Per-track overflow actions in a sheet (touch friendly, keyboard accessible). */
export function TrackActions({ track }: { readonly track: Track }) {
  const t = useT();
  const { player, catalog, playlists } = useServices();
  const session = useSession();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const username = session.status === 'active' ? session.username : '';

  const owned = useQuery({
    queryKey: ['playlists'],
    enabled: open,
    queryFn: ({ signal }) => playlists.list(signal),
  });
  const editable =
    owned.data?.ok === true
      ? owned.data.value.filter((playlist) => canEditPlaylist(playlist, username))
      : [];

  const fail = (error: AppError): void => {
    setNotice({ kind: 'error', text: t(errorMessageKey(error)) });
  };

  const startRadio = async (): Promise<void> => {
    const similar = await catalog.similarSongs(track.id);
    if (!similar.ok) {
      fail(similar.error);
      return;
    }
    if (similar.value.length === 0) {
      setNotice({ kind: 'info', text: t('track.radioEmpty') });
      return;
    }
    await player.playTracks([track, ...similar.value], 0);
    setOpen(false);
  };

  const addToPlaylist = async (id: string, name: string): Promise<void> => {
    const result = await playlists.add(id, [track.id]);
    if (!result.ok) {
      fail(result.error);
      return;
    }
    if (result.value.status === 'applied' || result.value.status === 'queued') {
      setNotice({ kind: 'info', text: t('playlist.added', { name }) });
      await client.invalidateQueries({ queryKey: ['playlist', id] });
    } else {
      setNotice({
        kind: 'error',
        text: t(result.value.status === 'uncertain' ? 'playlist.uncertain' : 'playlist.notApplied'),
      });
    }
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setNotice(null);
      }}
    >
      <Dialog.Trigger asChild>
        <IconButton
          label={t('track.more', { title: track.title })}
          icon={<MoreVertical aria-hidden="true" className="size-5" />}
        />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content className="fixed bottom-0 left-1/2 z-50 flex max-h-[80vh] w-[min(100vw,28rem)] -translate-x-1/2 flex-col gap-1 overflow-y-auto rounded-t-2xl bg-[var(--color-surface-1)] p-4 pb-[calc(1rem+var(--safe-bottom))] shadow-xl md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-2xl">
          <Dialog.Title className="truncate text-lg font-bold">{track.title}</Dialog.Title>
          <Dialog.Description className="mb-2 truncate text-sm text-[var(--color-text-muted)]">
            {track.artist}
          </Dialog.Description>
          <DownloadAction collection={{ kind: 'track', id: track.id }} tracks={[track]} />
          <ActionButton
            icon={<ListEnd aria-hidden="true" className="size-5" />}
            onClick={() => {
              void player.addToEnd([track]).then(() => {
                setNotice({ kind: 'info', text: t('track.queued') });
              });
            }}
          >
            {t('track.addToQueue')}
          </ActionButton>
          <ActionButton
            icon={<ListStart aria-hidden="true" className="size-5" />}
            onClick={() => {
              void player.playNext([track]).then(() => {
                setNotice({ kind: 'info', text: t('track.queuedNext') });
              });
            }}
          >
            {t('track.playNext')}
          </ActionButton>
          <ActionButton
            icon={<Radio aria-hidden="true" className="size-5" />}
            onClick={() => void startRadio()}
          >
            {t('track.startRadio')}
          </ActionButton>

          <p className="mt-2 flex items-center gap-2 px-1 text-sm font-semibold">
            <ListPlus aria-hidden="true" className="size-5" />
            {t('playlist.addToPlaylist')}
          </p>
          {owned.data?.ok === true && editable.length === 0 ? (
            <p className="px-1 text-sm text-[var(--color-text-muted)]">{t('track.noPlaylists')}</p>
          ) : null}
          {editable.map((playlist) => (
            <Button
              key={playlist.id}
              variant="ghost"
              className="w-full justify-start"
              onClick={() => void addToPlaylist(playlist.id, playlist.name)}
            >
              {playlist.name}
            </Button>
          ))}

          {notice === null ? null : (
            <p role={notice.kind === 'error' ? 'alert' : 'status'} className="mt-2 px-1 text-sm">
              {notice.text}
            </p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
