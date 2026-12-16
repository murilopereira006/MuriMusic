import { Music } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../cn';

export interface CoverProps {
  readonly src?: string | undefined;
  /** Describes the album or playlist; never decorative text such as "cover". */
  readonly alt: string;
  readonly className?: string;
}

/** Artwork with a graceful placeholder: missing or broken covers never break the layout. */
export function Cover({ src, alt, className }: CoverProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const frame = cn(
    'aspect-square w-full overflow-hidden rounded-md bg-[var(--color-surface-2)]',
    className,
  );
  if (src === undefined || failedSrc === src) {
    return (
      <div
        data-testid="cover-placeholder"
        role="presentation"
        className={cn(frame, 'grid place-items-center')}
      >
        <Music aria-hidden="true" className="size-1/3 text-[var(--color-text-muted)]" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => {
        setFailedSrc(src);
      }}
      className={cn(frame, 'object-cover')}
    />
  );
}
