import {
  AlbumListPage,
  AlbumPage,
  ArtistPage,
  AppShell,
  DownloadsPage,
  FavoritesPage,
  GlobalShortcuts,
  LibraryPage,
  PlaylistLinks,
  MiniPlayer,
  PlayerPage,
  QueuePage,
  PlaylistPage,
  GenrePage,
  HomePage,
  SearchPage,
  SessionGate,
  SettingsPage,
  SyncPage,
  SyncStatus,
} from '@murimusic/ui';
import type { RouteObject } from 'react-router';

export const appRoutes: RouteObject[] = [
  {
    element: (
      <SessionGate>
        <GlobalShortcuts />
        <AppShell
          library={<PlaylistLinks />}
          panel={
            <>
              <PlayerPage />
              <QueuePage />
            </>
          }
          player={<MiniPlayer />}
          status={<SyncStatus />}
        />
      </SessionGate>
    ),
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/albums/:kind', element: <AlbumListPage /> },
      { path: '/search', element: <SearchPage /> },
      { path: '/genre/:name', element: <GenrePage /> },
      { path: '/album/:id', element: <AlbumPage /> },
      { path: '/artist/:id', element: <ArtistPage /> },
      { path: '/player', element: <PlayerPage /> },
      { path: '/queue', element: <QueuePage /> },
      { path: '/downloads', element: <DownloadsPage /> },
      { path: '/sync', element: <SyncPage /> },
      { path: '/library', element: <LibraryPage /> },
      { path: '/favorites', element: <FavoritesPage /> },
      { path: '/playlist/:id', element: <PlaylistPage /> },
      { path: '/settings', element: <SettingsPage /> },
    ],
  },
];
