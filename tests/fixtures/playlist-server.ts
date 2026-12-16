import { http, HttpResponse, type HttpHandler } from 'msw';
import { restUrl } from './msw';
import { catalog, failedEnvelope, okEnvelope } from './subsonic';

export interface FakePlaylist {
  id: string;
  name: string;
  owner: string;
  public: boolean;
  readonly?: boolean;
  comment?: string;
  changed: string;
  tracks: string[];
}

export type FailureMode = 'none' | 'drop-reply-after-apply' | 'fail-before-apply';

/**
 * Stateful in-memory playlist server following the documented updatePlaylist/createPlaylist
 * semantics (removals by snapshot index, then additions; replace through createPlaylist playlistId).
 * It can lose the reply of a mutation to exercise uncertain outcomes. It is NOT proof of Navidrome
 * behaviour, only a deterministic fixture.
 */
export class FakePlaylistServer {
  readonly playlists = new Map<string, FakePlaylist>();
  failure: FailureMode = 'none';
  /** Runs when a mutation is dropped before applying, to simulate a concurrent writer. */
  concurrentWrite: (() => void) | undefined;
  readonly calls: string[] = [];
  private clock = 0;

  add(playlist: Omit<FakePlaylist, 'changed'> & { changed?: string }): FakePlaylist {
    const full = { ...playlist, changed: playlist.changed ?? this.tick() };
    this.playlists.set(full.id, full);
    return full;
  }

  tick(): string {
    this.clock += 1;
    return new Date(Date.UTC(2026, 11, 15, 12, 0, this.clock)).toISOString();
  }

  private wire(p: FakePlaylist): object {
    return {
      id: p.id,
      name: p.name,
      owner: p.owner,
      public: p.public,
      readonly: p.readonly,
      comment: p.comment,
      changed: p.changed,
      songCount: p.tracks.length,
    };
  }

  private entries(p: FakePlaylist): object[] {
    return p.tracks.map(
      (id) => catalog.songs.find((s) => s.id === id) ?? { id, title: `Track ${id}` },
    );
  }

  handlers(): HttpHandler[] {
    const params = async (request: Request): Promise<URLSearchParams> => {
      const merged = new URLSearchParams(new URL(request.url).search);
      if (request.method === 'POST') {
        for (const [k, v] of new URLSearchParams(await request.text())) merged.append(k, v);
      }
      return merged;
    };
    const mutate = (
      endpoint: string,
      apply: (q: URLSearchParams) => object | undefined,
    ): HttpHandler =>
      http.all(restUrl(endpoint), async ({ request }) => {
        this.calls.push(endpoint);
        const q = await params(request);
        if (this.failure === 'fail-before-apply') {
          this.concurrentWrite?.();
          return new HttpResponse(null, { status: 503 });
        }
        const body = apply(q);
        if (this.failure === 'drop-reply-after-apply')
          return new HttpResponse(null, { status: 503 });
        return HttpResponse.json(body ?? okEnvelope({}));
      });

    return [
      http.get(restUrl('getPlaylists'), () => {
        this.calls.push('getPlaylists');
        return HttpResponse.json(
          okEnvelope({
            playlists: { playlist: [...this.playlists.values()].map((p) => this.wire(p)) },
          }),
        );
      }),
      http.get(restUrl('getPlaylist'), ({ request }) => {
        this.calls.push('getPlaylist');
        const p = this.playlists.get(new URL(request.url).searchParams.get('id') ?? '');
        if (p === undefined) return HttpResponse.json(failedEnvelope(70));
        return HttpResponse.json(
          okEnvelope({ playlist: { ...this.wire(p), entry: this.entries(p) } }),
        );
      }),
      mutate('updatePlaylist', (q) => {
        const p = this.playlists.get(q.get('playlistId') ?? '');
        if (p === undefined) return failedEnvelope(70);
        const remove = new Set(q.getAll('songIndexToRemove').map(Number));
        p.tracks = [...p.tracks.filter((_, i) => !remove.has(i)), ...q.getAll('songIdToAdd')];
        if (q.has('name')) p.name = q.get('name') ?? p.name;
        if (q.has('comment')) p.comment = q.get('comment') ?? '';
        if (q.has('public')) p.public = q.get('public') === 'true';
        p.changed = this.tick();
        return undefined;
      }),
      mutate('createPlaylist', (q) => {
        const replaceId = q.get('playlistId');
        if (replaceId !== null) {
          const p = this.playlists.get(replaceId);
          if (p === undefined) return failedEnvelope(70);
          p.tracks = q.getAll('songId');
          p.changed = this.tick();
          return okEnvelope({ playlist: { ...this.wire(p), entry: this.entries(p) } });
        }
        const created = this.add({
          id: `pl-${String(this.playlists.size + 1)}`,
          name: q.get('name') ?? '',
          owner: 'ana',
          public: false,
          tracks: q.getAll('songId'),
        });
        return okEnvelope({ playlist: { ...this.wire(created), entry: this.entries(created) } });
      }),
      mutate('deletePlaylist', (q) => {
        const id = q.get('id') ?? '';
        if (!this.playlists.delete(id)) return failedEnvelope(70);
        return undefined;
      }),
    ];
  }
}
