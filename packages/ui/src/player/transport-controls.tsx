import { useT } from '@murimusic/i18n';
import { Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import type { Repeat as RepeatMode } from '@murimusic/core';
import { IconButton } from '../components/icon-button';
import { usePlayerView, useServices } from '../services';
import { isActive } from './current';

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: 'queue', queue: 'track', track: 'off' };

export function PlayPauseButton({ className }: { readonly className?: string }) {
  const t = useT();
  const { player } = useServices();
  const view = usePlayerView();
  const active = isActive(view.status);
  return (
    <IconButton
      label={t(active ? 'player.pause' : 'player.play')}
      icon={
        active ? (
          <Pause aria-hidden="true" className="size-6" />
        ) : (
          <Play aria-hidden="true" className="size-6" />
        )
      }
      onClick={() => void player.toggle()}
      {...(className === undefined ? {} : { className })}
    />
  );
}

export function TransportControls() {
  const t = useT();
  const { player } = useServices();
  const view = usePlayerView();
  const repeatKey = `player.repeat.${view.repeat}` as const;
  return (
    <div className="flex items-center justify-center gap-2">
      <IconButton
        label={t('player.shuffle')}
        pressed={view.shuffle}
        icon={<Shuffle aria-hidden="true" className="size-5" />}
        onClick={() => void player.setShuffle(!view.shuffle)}
      />
      <IconButton
        label={t('player.previous')}
        icon={<SkipBack aria-hidden="true" className="size-6" />}
        onClick={() => void player.previous()}
      />
      <PlayPauseButton className="size-12 bg-[var(--color-accent)] text-[var(--color-on-accent)] hover:bg-[var(--accent-hover)]" />
      <IconButton
        label={t('player.next')}
        icon={<SkipForward aria-hidden="true" className="size-6" />}
        onClick={() => void player.next()}
      />
      <IconButton
        label={t(repeatKey)}
        pressed={view.repeat !== 'off'}
        icon={
          view.repeat === 'track' ? (
            <Repeat1 aria-hidden="true" className="size-5" />
          ) : (
            <Repeat aria-hidden="true" className="size-5" />
          )
        }
        onClick={() => void player.setRepeat(NEXT_REPEAT[view.repeat])}
      />
    </div>
  );
}
