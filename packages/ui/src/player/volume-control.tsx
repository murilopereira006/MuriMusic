import { useState } from 'react';
import { useT } from '@murimusic/i18n';
import { Volume2, VolumeX } from 'lucide-react';
import { useServices } from '../services';
import { Slider } from '../components/slider';

export function VolumeControl() {
  const { volume } = useServices();
  const t = useT();
  const [preview, setPreview] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  if (!volume) return null;
  const level = preview ?? volume.level;
  const Icon = level === 0 ? VolumeX : Volume2;
  return (
    <div
      className="relative hidden w-32 items-center gap-2 px-2 md:flex"
      onPointerCancel={() => {
        setPreview(null);
      }}
    >
      <Icon aria-hidden="true" size={20} />
      <Slider
        label={t('player.volume')}
        value={level}
        max={100}
        onValueChange={setPreview}
        onValueCommit={(value) => {
          void volume.set(value).then((ok) => {
            setFailed(!ok);
            setPreview((current) => (current === value ? null : current));
          });
        }}
      />
      {failed ? (
        <span
          role="alert"
          className="absolute bottom-full rounded bg-[var(--color-surface-2)] p-2 text-sm"
        >
          {t('player.volumeError')}
        </span>
      ) : null}
    </div>
  );
}
