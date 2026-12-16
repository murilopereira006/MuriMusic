import {
  AlbumListPage,
  AlbumPage,
  ArtistPage,
  AppShell,
  DownloadsPage,
  FavoritesPage,
  LibraryPage,
  MiniPlayer,
  PlayerPage,
  QueuePage,
  PlaylistPage,
  GenrePage,
  HomePage,
  SearchPage,
  SessionGate,
  SettingsPage,
} from '@murimusic/ui';
import type { RouteObject } from 'react-router';

export const appRoutes: RouteObject[] = [
  {
    element: (
      <SessionGate>
        <AppShell player={<MiniPlayer />} />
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
      { path: '/library', element: <LibraryPage /> },
      { path: '/favorites', element: <FavoritesPage /> },
      { path: '/playlist/:id', element: <PlaylistPage /> },
      { path: '/settings', element: <SettingsPage /> },
    ],
  },
];
