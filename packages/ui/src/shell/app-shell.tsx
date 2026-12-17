import { Brand } from '../components/brand';
import { IconButton } from '../components/icon-button';
import { useT, type MessageKey } from '@murimusic/i18n';
import {
  PanelRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  PanelLeft,
  Home,
  Library,
  Search,
  Settings,
} from 'lucide-react';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import {
  NavigationType,
  NavLink,
  Outlet,
  useNavigate,
  useNavigationType,
  useLocation,
} from 'react-router';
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
  readonly panel?: ReactNode;
  readonly library?: ReactNode;
  /** Offline / sync status, shown above the page content. */
  readonly status?: ReactNode;
}

/**
 * One navigation landmark that is a bottom tab bar on narrow screens and a sidebar from `md` up.
 * Safe-area insets keep it clear of notches and gesture bars.
 */
export function AppShell({ player, panel, library, status }: AppShellProps) {
  const t = useT();
  const { pathname, key } = useLocation();
  const navigate = useNavigate();
  const action = useNavigationType();
  const [history, setHistory] = useState({ keys: [key], index: 0 });
  if (history.keys[history.index] !== key) {
    const found = history.keys.indexOf(key);
    const keys = history.keys.slice(0, history.index + (action === NavigationType.Replace ? 0 : 1));
    setHistory(
      found >= 0
        ? { keys: history.keys, index: found }
        : action === NavigationType.Pop
          ? { keys: [key], index: 0 }
          : { keys: [...keys, key], index: keys.length },
    );
  }
  const [compact, setCompact] = useState(
    () => localStorage.getItem('muri.rail.compact') === 'true',
  );
  const [width, setWidth] = useState(() =>
    Math.min(320, Math.max(208, Number(localStorage.getItem('muri.rail.width')) || 224)),
  );
  const [expanded, setExpanded] = useState(() => localStorage.getItem('muri.panel') === 'true');
  useEffect(() => {
    try {
      localStorage.setItem('muri.rail.compact', String(compact));
      localStorage.setItem('muri.rail.width', String(width));
      localStorage.setItem('muri.panel', String(expanded));
    } catch {
      /* Storage may be full. Keep the layout for this session. */
    }
  }, [compact, width, expanded]);
  const showPanel = expanded && pathname !== '/queue' && pathname !== '/player';
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  // After a route change keyboard and screen reader users start at the new content, not the nav.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const field =
      pathname === '/search'
        ? main.current?.querySelector<HTMLInputElement>('input[type=search]')
        : null;
    (field ?? main.current)?.focus();
    if (main.current) main.current.scrollTop = 0;
  }, [pathname]);
  return (
    <div
      data-playing={pathname === '/player'}
      style={{ '--preferred': String(width) + 'px' } as React.CSSProperties}
      data-compact={compact}
      className="workspace grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto_auto] bg-[var(--color-bg)] text-[var(--color-text)] md:grid-rows-[minmax(0,1fr)_auto] md:gap-2 md:p-2"
    >
      <a
        href="#content"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-[var(--color-surface-3)] focus:px-3 focus:py-2"
      >
        {t('a11y.skipToContent')}
      </a>
      <main
        ref={main}
        id="content"
        tabIndex={-1}
        className="min-h-0 min-w-0 overflow-y-auto bg-[var(--color-surface-1)] md:rounded-xl pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)] md:col-start-2 md:row-start-1"
      >
        <div className="flex items-center gap-1 px-3 pt-2">
          <IconButton
            label={t('nav.back')}
            icon={<ChevronLeft aria-hidden="true" />}
            disabled={history.index === 0}
            onClick={() => void navigate(-1)}
          />
          <IconButton
            label={t('nav.forward')}
            icon={<ChevronRight aria-hidden="true" />}
            disabled={history.index === history.keys.length - 1}
            onClick={() => void navigate(1)}
          />
          {pathname !== '/search' ? (
            <NavLink
              to="/search"
              className="ml-2 hidden min-h-11 w-full max-w-md items-center gap-3 rounded-full bg-[var(--color-surface-2)] px-4 text-sm text-[var(--color-text-muted)] hover:bg-[var(--hover)] md:flex"
            >
              <Search size={20} aria-hidden="true" />
              {t('search.placeholder')}
              <kbd
                aria-hidden="true"
                className="ml-auto rounded border border-[var(--control-edge)] px-2"
              >
                /
              </kbd>
            </NavLink>
          ) : null}
          {panel && pathname !== '/queue' && pathname !== '/player' ? (
            <IconButton
              className="ml-auto max-xl:hidden"
              label={t('nav.panel')}
              pressed={expanded}
              icon={<PanelRight aria-hidden="true" />}
              onClick={() => {
                setExpanded(!expanded);
              }}
            />
          ) : null}
        </div>
        {status}
        <div className="mx-auto w-full md:p-2 xl:p-4">
          <Outlet />
        </div>
      </main>
      {showPanel && panel ? (
        <aside
          aria-label={t('nav.panel')}
          className="hidden min-h-0 overflow-y-auto rounded-xl bg-[var(--color-surface-1)] xl:col-start-3 xl:row-start-1 xl:block xl:w-96"
        >
          {panel}
        </aside>
      ) : null}
      {pathname === '/player' || player === undefined ? null : (
        <div className="md:col-span-full md:row-start-2">{player}</div>
      )}
      <nav
        aria-label={t('nav.main')}
        className={cn(
          'flex justify-around border-t border-[var(--color-surface-2)] bg-[var(--color-surface-1)] pb-[var(--safe-bottom)]',
          'md:col-start-1 md:row-span-1 md:row-start-1 md:flex-col md:justify-start md:gap-1 md:border-t-0 md:overflow-y-auto md:rounded-xl md:p-3',
        )}
      >
        {
          <div className="hidden items-center justify-between md:flex">
            <Brand />
            <IconButton
              label={t(compact ? 'nav.expand' : 'nav.collapse')}
              icon={<PanelLeft size={20} aria-hidden="true" />}
              onClick={() => {
                setCompact(!compact);
              }}
            />
          </div>
        }
        {[
          ...NAV_ITEMS,
          {
            to: '/downloads',
            labelKey: 'nav.downloads' as const,
            icon: <Download aria-hidden="true" />,
          },
          {
            to: '/favorites',
            labelKey: 'favorites.title' as const,
            icon: <Heart aria-hidden="true" />,
          },
        ].map((item) => (
          <NavLink
            key={item.to}
            aria-label={t(item.labelKey)}
            title={t(item.labelKey)}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn(
                (item.to === '/downloads' || item.to === '/favorites') && 'max-md:hidden',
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
        {compact ? null : library}
        {!compact ? (
          <input
            className="mt-auto hidden h-6 w-full accent-[var(--color-text-muted)] lg:block"
            title={t('nav.width')}
            type="range"
            aria-label={t('nav.width')}
            min={208}
            max={320}
            step={8}
            value={width}
            onChange={(e) => {
              setWidth(e.currentTarget.valueAsNumber);
            }}
          />
        ) : null}
      </nav>
    </div>
  );
}
