import { err, ok, type AppError, type Result, type Track } from '@murimusic/core';
import { z } from 'zod';
import { signalOptions } from './browsing';
import type { SubsonicClient } from './client';
import { songSchema } from './dto';
import { songToTrack } from './mappers';
import { parseChild } from './parse';

export interface PlayQueueSave {
  readonly trackIds: readonly string[];
  readonly currentIndex?: number;
  readonly positionMs: number;
}

export interface RemotePlayQueue {
  readonly tracks: readonly Track[];
  readonly currentIndex: number;
  /** True when the server cannot say which occurrence of a repeated id was current. */
  readonly currentIsAmbiguous: boolean;
  readonly positionMs: number;
  readonly changed?: string;
  readonly changedBy?: string;
}

const queueBody = {
  position: z.number().optional(),
  changed: z.string().optional(),
  changedBy: z.string().optional(),
  entry: z.array(songSchema).default([]),
};
const classicSchema = z.object({
  playQueue: z.looseObject({ current: z.string().optional(), ...queueBody }).optional(),
});
const indexSchema = z.object({
  playQueueByIndex: z.looseObject({ currentIndex: z.number().optional(), ...queueBody }).optional(),
});

export class PlayQueueApi {
  constructor(
    private readonly client: SubsonicClient,
    private readonly features: { readonly indexBasedQueue: boolean },
  ) {}

  /** Positions are milliseconds on the wire for both queue endpoints. Sending no ids clears the queue. */
  async save(queue: PlayQueueSave, signal?: AbortSignal): Promise<Result<void, AppError>> {
    const { trackIds, currentIndex } = queue;
    if (!Number.isInteger(queue.positionMs) || queue.positionMs < 0)
      return err({ kind: 'invalid_input', field: 'positionMs' });
    if (
      currentIndex !== undefined &&
      (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= trackIds.length)
    ) {
      return err({ kind: 'invalid_input', field: 'currentIndex' });
    }
    const hasQueue = trackIds.length > 0 && currentIndex !== undefined;
    const method = this.client.supportsFormPost ? 'POST' : 'GET';
    const call = this.features.indexBasedQueue
      ? this.client.call(
          'savePlayQueueByIndex',
          [
            ['id', trackIds],
            ['currentIndex', hasQueue ? currentIndex : undefined],
            ['position', hasQueue ? queue.positionMs : undefined],
          ],
          { method, idempotent: true, ...signalOptions(signal) },
        )
      : this.client.call(
          'savePlayQueue',
          [
            ['id', trackIds],
            ['current', hasQueue ? trackIds[currentIndex] : undefined],
            ['position', hasQueue ? queue.positionMs : undefined],
          ],
          { method, idempotent: true, ...signalOptions(signal) },
        );
    const res = await call;
    return res.ok ? ok(undefined) : res;
  }

  /** Returns null when the account has no saved queue (an empty queue is not an error). */
  async get(signal?: AbortSignal): Promise<Result<RemotePlayQueue | null, AppError>> {
    if (this.features.indexBasedQueue) {
      const res = await this.client.call('getPlayQueueByIndex', [], signalOptions(signal));
      if (!res.ok) return res;
      const parsed = parseChild(indexSchema, res.value);
      if (!parsed.ok) return parsed;
      const queue = parsed.value.playQueueByIndex;
      if (queue === undefined) return ok(null);
      return ok(buildQueue(queue.entry.map(songToTrack), queue.currentIndex, queue, false));
    }
    const res = await this.client.call('getPlayQueue', [], signalOptions(signal));
    if (!res.ok) return res;
    const parsed = parseChild(classicSchema, res.value);
    if (!parsed.ok) return parsed;
    const queue = parsed.value.playQueue;
    if (queue === undefined) return ok(null);
    const tracks = queue.entry.map(songToTrack);
    const index =
      queue.current === undefined ? -1 : tracks.findIndex((t) => t.id === queue.current);
    const duplicates = index >= 0 && tracks.filter((t) => t.id === queue.current).length > 1;
    return ok(buildQueue(tracks, index >= 0 ? index : undefined, queue, duplicates));
  }
}

function buildQueue(
  tracks: readonly Track[],
  currentIndex: number | undefined,
  raw: {
    readonly position?: number | undefined;
    readonly changed?: string | undefined;
    readonly changedBy?: string | undefined;
  },
  ambiguous: boolean,
): RemotePlayQueue | null {
  if (tracks.length === 0) return null;
  const index =
    currentIndex !== undefined && currentIndex >= 0 && currentIndex < tracks.length
      ? currentIndex
      : 0;
  const validCurrent = index === currentIndex;
  const duration = tracks[index]?.durationMs;
  const requested = validCurrent ? Math.max(0, Math.round(raw.position ?? 0)) : 0;
  return {
    tracks,
    currentIndex: index,
    currentIsAmbiguous: ambiguous,
    positionMs: duration === undefined ? requested : Math.min(requested, duration),
    ...(raw.changed === undefined ? {} : { changed: raw.changed }),
    ...(raw.changedBy === undefined ? {} : { changedBy: raw.changedBy }),
  };
}
