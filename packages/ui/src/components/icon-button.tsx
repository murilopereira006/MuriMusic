import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Accessible name. Icon-only controls must always be named. */
  readonly label: string;
  readonly icon: ReactNode;
  /** Present for toggles (favorite, shuffle, repeat). */
  readonly pressed?: boolean;
}

export function IconButton({ label, icon, pressed, className, type, ...props }: IconButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-2)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] disabled:opacity-40',
        pressed === true && 'ring-1 ring-inset ring-current',
        pressed === true && 'text-[var(--color-accent)]',
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}
