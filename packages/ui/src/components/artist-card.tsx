import type { Artist } from '@murimusic/core';
import { Link } from 'react-router';
import { Cover } from './cover';
import { useServices } from '../services';

export function ArtistCard({ artist }: { readonly artist: Artist }) {
  const { catalog } = useServices();
  return (
    <Link
      className="flex w-36 flex-col gap-3 rounded-lg p-2 text-center text-sm font-semibold hover:bg-[var(--hover)]"
      to={'/artist/' + encodeURIComponent(artist.id)}
    >
      <Cover src={catalog.coverUrl(artist.coverArt, 300)} alt="" className="rounded-full" />
      <span className="truncate">{artist.name}</span>
    </Link>
  );
}
