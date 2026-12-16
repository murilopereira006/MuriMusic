import { beforeAll, describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '../../packages/storage/src/index';
import { MemoryFileSystem } from '../../packages/storage/src/testing';
import { SyncService } from '../../apps/player/src/composition/sync-service';
import { apis, BASE, clientFor, prepareServer, USER } from './support';

const api = apis(clientFor());
const remote = { starred: api.starred, scrobble: api.scrobble, playlists: api.playlists };
const scope = { serverId: BASE, accountId: USER };

async function someTrackIds(): Promise<string[]> {
  const found = await api.search.search({ query: 'Faixa' });
  if (!found.ok) throw new Error('search failed');
  return found.value.songs.items.map((t) => t.id);
}

beforeAll(async () => {
  await prepareServer(2);
});

describe('live Navidrome: offline queue reconciliation', () => {
  it('replays favorites and a playlist draft recorded offline once the connection returns', async () => {
    const [a, b] = await someTrackIds();
    if (a === undefined || b === undefined) throw new Error('need two tracks');
    const state = { offline: true };
    const created = await SyncService.create({
      store: new AtomicJsonStore(new MemoryFileSystem(), 'sync'),
      scope,
      apis: remote,
      isOffline: () => state.offline,
    });
    if (!created.ok) throw new Error('sync service failed to start');
    const sync = created.value;

    // Offline: toggling favorites twice keeps only the final intent per track.
    await sync.record('track', a, true, 'A');
    await sync.record('track', b, true, 'B');
    await sync.record('track', b, false, 'B');
    await sync.createDraft('Rascunho offline', [a]);
    expect(sync.getView().ops.length).toBeGreaterThan(0);

    state.offline = false;
    await sync.syncNow();
    expect(sync.getView().ops).toEqual([]);

    const starred = await api.starred.getStarred();
    expect(starred.ok && starred.value.songs.map((t) => t.id)).toContain(a);
    expect(starred.ok && starred.value.songs.map((t) => t.id)).not.toContain(b);

    const lists = await api.playlists.getPlaylists();
    const draft = lists.ok ? lists.value.find((p) => p.name === 'Rascunho offline') : undefined;
    expect(draft).toBeDefined();
    if (draft !== undefined) {
      const detail = await api.playlists.getPlaylist(draft.id);
      expect(detail.ok && detail.value.tracks.map((t) => t.id)).toEqual([a]);
      await api.playlists.deletePlaylist(draft.id);
    }
    await api.starred.unstar({ trackIds: [a] });
  });
});
