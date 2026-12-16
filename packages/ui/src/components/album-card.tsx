import { Link } from 'react-router';
import { Cover } from './cover';

export interface AlbumCardProps {
  readonly id: string;
  readonly name: string;
  readonly artist: string;
  readonly coverUrl?: string | undefined;
}

export function AlbumCard({ id, name, artist, coverUrl }: AlbumCardProps) {
  return (
    <Link
      to={`/album/${encodeURIComponent(id)}`}
      className="flex w-36 shrink-0 flex-col gap-2 rounded-lg p-2 hover:bg-[var(--color-surface-1)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] md:w-44"
    >
      <Cover src={coverUrl} alt="" />
      <span className="line-clamp-2 text-sm font-semibold">{name}</span>
      <span className="line-clamp-1 text-xs text-[var(--color-text-muted)]">{artist}</span>
    </Link>
  );
}
