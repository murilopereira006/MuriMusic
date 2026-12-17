import { useT } from '@murimusic/i18n';
import { useState } from 'react';
import { Slider } from '../components/slider';
import { formatDuration } from '../lib/format';
import { usePlayerView, useServices } from '../services';
import { currentEntry } from './current';

export function SeekBar() {
  const t = useT();
  const { player } = useServices();
  const view = usePlayerView();
  const [preview, setPreview] = useState<number | null>(null);
  const duration = view.durationMs ?? currentEntry(view)?.track.durationMs ?? 0;
  const position = Math.min(duration, preview ?? view.positionMs);
  return (
    <div
      className="flex items-center gap-3 text-xs tabular-nums text-[var(--color-text-muted)]"
      onPointerCancel={() => {
        setPreview(null);
      }}
    >
      <span>{formatDuration(position)}</span>
      <Slider
        label={t('player.seek')}
        value={Math.floor(position / 1000)}
        max={Math.floor(duration / 1000)}
        disabled={duration < 1000}
        onValueChange={(s) => {
          setPreview(s * 1000);
        }}
        onValueCommit={(seconds) => {
          setPreview(null);
          if (player.getView().currentEntryId === view.currentEntryId)
            void player.seek(seconds * 1000);
        }}
      />
      <span>{formatDuration(duration)}</span>
    </div>
  );
}
