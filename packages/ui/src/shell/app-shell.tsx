import { useT, type MessageKey } from '@murimusic/i18n';
import { Home, Library, Search, Settings } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '../cn';

export interface NavItem {
  readonly to: string;
  readonly labelKey: MessageKey;
  readonly icon: ReactNode;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', labelKey: 'nav.home', icon: <Home aria-hidden="true" className="size-6" /> },
  { to: '/search', labelKey: 'nav.search', icon: <Search aria-hidden="true" className="size-6" /> },
  {
    to: '/library',
    labelKey: 'nav.library',
    icon: <Library aria-hidden="true" className="size-6" />,
  },
  {
    to: '/settings',
    labelKey: 'nav.settings',
    icon: <Settings aria-hidden="true" className="size-6" />,
  },
];

export interface AppShellProps {
  /** Mini player (mobile) or player bar (desktop); rendered only when there is something to play. */
  readonly player?: ReactNode;
  /** Offline / sync status, shown above the page content. */
  readonly status?: ReactNode;
}

/**
 * One navigation landmark that is a bottom tab bar on narrow screens and a sidebar from `md` up.
 * Safe-area insets keep it clear of notches and gesture bars.
 */
export function AppShell({ player, status }: AppShellProps) {
  const t = useT();
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  // After a route change keyboard and screen reader users start at the new content, not the nav.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    main.current?.focus();
  }, [pathname]);
  return (
    <div className="grid h-dvh grid-rows-[1fr_auto_auto] bg-[var(--color-bg)] text-[var(--color-text)] md:grid-cols-[15rem_1fr] md:grid-rows-[1fr_auto]">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-[var(--color-surface-3)] focus:px-3 focus:py-2"
      >
        {t('a11y.skipToContent')}
      </a>
      <main
        ref={main}
        id="content"
        tabIndex={-1}
        className="min-h-0 overflow-y-auto pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)] md:col-start-2 md:row-start-1"
      >
        {status}
        <div className="mx-auto w-full max-w-6xl">
          <Outlet />
        </div>
      </main>
      {player === undefined ? null : <div className="md:col-span-2 md:row-start-2">{player}</div>}
      <nav
        aria-label={t('nav.main')}
        className={cn(
          'flex justify-around border-t border-[var(--color-surface-2)] bg-[var(--color-surface-1)] pb-[var(--safe-bottom)]',
          'md:col-start-1 md:row-span-1 md:row-start-1 md:flex-col md:justify-start md:gap-1 md:border-t-0 md:border-r md:p-3 md:pt-[var(--safe-top)]',
        )}
      >
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn(
                'flex min-h-14 min-w-14 flex-1 flex-col items-center justify-center gap-1 px-2 text-xs md:min-h-11 md:flex-none md:flex-row md:justify-start md:gap-3 md:rounded-md md:px-3 md:text-sm',
                isActive
                  ? 'text-[var(--color-accent)] md:bg-[var(--color-surface-2)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]',
              )
            }
          >
            {item.icon}
            <span>{t(item.labelKey)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
