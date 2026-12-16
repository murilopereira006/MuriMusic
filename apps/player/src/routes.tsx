import { useT, type MessageKey } from '@murimusic/i18n';
import { AlbumListPage, AppShell, HomePage, SessionGate, SettingsPage } from '@murimusic/ui';
import type { RouteObject } from 'react-router';

function PlaceholderPage({ titleKey }: { readonly titleKey: MessageKey }) {
  const t = useT();
  return (
    <section className="p-4">
      <h1 className="text-2xl font-bold">{t(titleKey)}</h1>
    </section>
  );
}

export const appRoutes: RouteObject[] = [
  {
    element: (
      <SessionGate>
        <AppShell />
      </SessionGate>
    ),
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/albums/:kind', element: <AlbumListPage /> },
      { path: '/search', element: <PlaceholderPage titleKey="nav.search" /> },
      { path: '/library', element: <PlaceholderPage titleKey="nav.library" /> },
      { path: '/settings', element: <SettingsPage /> },
    ],
  },
];
