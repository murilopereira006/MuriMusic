import { cn } from '../cn';

/** Decorative placeholder block; the surrounding region announces loading. */
export function Skeleton({ className }: { readonly className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('motion-safe:animate-pulse rounded-md bg-[var(--color-surface-2)]', className)}
    />
  );
}
