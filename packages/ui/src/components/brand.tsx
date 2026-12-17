import { AudioLines } from 'lucide-react';
import { useT } from '@murimusic/i18n';

export function Brand() {
  const t = useT();
  return (
    <div className="brand flex items-center gap-2 text-xl font-bold tracking-tight">
      <AudioLines aria-hidden="true" strokeWidth={3} className="size-8 text-[var(--brand)]" />
      <span>{t('app.name')}</span>
    </div>
  );
}
