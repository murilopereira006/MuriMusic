import { useT } from '@murimusic/i18n';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart } from 'lucide-react';
import { useState } from 'react';
import { IconButton } from '../components/icon-button';
import { useServices } from '../services';
import type { FavoriteTarget } from './ports';

const OVERRIDES_KEY = ['favorite-overrides'] as const;
type Overrides = ReadonlyMap<string, boolean>;

const keyOf = (target: FavoriteTarget, id: string): string => `${target}:${id}`;

export interface FavoriteButtonProps {
  readonly target: FavoriteTarget;
  readonly id: string;
  readonly title: string;
}

/** Toggle with an optimistic update. Local overrides live in the query cache of this app instance. */
export function FavoriteButton({ target, id, title }: FavoriteButtonProps) {
  const t = useT();
  const { favorites } = useServices();
  const client = useQueryClient();
  const [failed, setFailed] = useState(false);

  const starred = useQuery({
    queryKey: ['starred'],
    queryFn: ({ signal }) => favorites.starred(signal),
  });
  const overrides = useQuery<Overrides>({
    queryKey: OVERRIDES_KEY,
    queryFn: () => new Map<string, boolean>(),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const fromServer =
    starred.data?.ok === true &&
    (target === 'track'
      ? starred.data.value.songs.some((s) => s.id === id)
      : target === 'album'
        ? starred.data.value.albums.some((a) => a.id === id)
        : starred.data.value.artists.some((a) => a.id === id));
  const current = overrides.data?.get(keyOf(target, id)) ?? fromServer;

  const setOverride = (value: boolean | null): void => {
    const next = new Map(client.getQueryData<Overrides>(OVERRIDES_KEY) ?? []);
    if (value === null) next.delete(keyOf(target, id));
    else next.set(keyOf(target, id), value);
    client.setQueryData<Overrides>(OVERRIDES_KEY, next);
  };

  const toggle = async (): Promise<void> => {
    const next = !current;
    setFailed(false);
    setOverride(next);
    const result = await favorites.set(target, id, next, title);
    if (!result.ok) {
      setOverride(null);
      setFailed(true);
    }
  };

  return (
    <>
      <IconButton
        label={t(current ? 'favorite.remove' : 'favorite.add', { title })}
        pressed={current}
        onClick={() => void toggle()}
        icon={
          <Heart aria-hidden="true" className="size-5" fill={current ? 'currentColor' : 'none'} />
        }
      />
      {failed ? (
        <span role="alert" className="sr-only">
          {t('favorite.error')}
        </span>
      ) : null}
    </>
  );
}
