import { describe, expect, it } from 'vitest';
import { err, ok, type PlaylistDetail } from '@murimusic/core';
import { OpenSubsonicSyncRemote, type RemoteApis } from './opensubsonic-remote';

const detail: PlaylistDetail = {
  playlist: { id: 'pl', name: 'Rock', changed: 'c1' },
  tracks: [
    { id: 'a', title: 'A', artist: 'x' },
    { id: 'b', title: 'B', artist: 'x' },
  ],
};

function apis(log: string[], overrides: Partial<RemoteApis['playlists']> = {}): RemoteApis {
  return {
    starred: {
      star: (t) => {
        log.push(`star:${JSON.stringify(t)}`);
        return Promise.resolve(ok(undefined));
      },
      unstar: (t) => {
        log.push(`unstar:${JSON.stringify(t)}`);
        return Promise.resolve(ok(undefined));
      },
    },
    scrobble: {
      submit: (id, at) => {
        log.push(`scrobble:${id}:${String(at)}`);
        return Promise.resolve(ok({ status: 'uncertain' as const }));
      },
    },
    playlists: {
      getPlaylist: () => Promise.resolve(ok(detail)),
      createPlaylist: (r) => {
        log.push(`create:${r.name}`);
        return Promise.resolve(ok({ status: 'uncertain' as const }));
      },
      editPlaylist: (id, edit) => {
        log.push(`edit:${id}:${edit.rename ?? ''}`);
        return Promise.resolve(ok({ status: 'applied' as const, trackIds: [] }));
      },
      replaceTracks: (id, ids) => {
        log.push(`replace:${id}:${ids.join(',')}`);
        return Promise.resolve(ok({ status: 'applied' as const, trackIds: ids }));
      },
      ...overrides,
    },
  };
}

describe('OpenSubsonicSyncRemote', () => {
  it('maps favorites to star and unstar for each target kind', async () => {
    const log: string[] = [];
    const remote = new OpenSubsonicSyncRemote(apis(log));
    await remote.setFavorite('track', 't', true);
    await remote.setFavorite('album', 'al', false);
    await remote.setFavorite('artist', 'ar', true);
    expect(log).toEqual([
      'star:{"trackIds":["t"]}',
      'unstar:{"albumIds":["al"]}',
      'star:{"artistIds":["ar"]}',
    ]);
  });

  it('passes the original listening time and surfaces uncertainty', async () => {
    const log: string[] = [];
    const result = await new OpenSubsonicSyncRemote(apis(log)).submitScrobble('t', 123);
    expect(log).toEqual(['scrobble:t:123']);
    expect(result).toEqual(ok('uncertain'));
  });

  it('reads the playlist as name, sequence and change stamp', async () => {
    const result = await new OpenSubsonicSyncRemote(apis([])).fetchPlaylist('pl');
    expect(result).toEqual(ok({ name: 'Rock', trackIds: ['a', 'b'], changed: 'c1' }));
  });

  it('replaces tracks first and renames only when a name is given', async () => {
    const log: string[] = [];
    const remote = new OpenSubsonicSyncRemote(apis(log));
    await remote.replacePlaylist('pl', { trackIds: ['a'] });
    await remote.replacePlaylist('pl', { trackIds: ['a'], name: 'New' });
    expect(log).toEqual(['replace:pl:a', 'replace:pl:a', 'edit:pl:New']);
  });

  it('does not rename after a track replacement that was not applied', async () => {
    const log: string[] = [];
    const remote = new OpenSubsonicSyncRemote(
      apis(log, { replaceTracks: () => Promise.resolve(ok({ status: 'uncertain' as const })) }),
    );
    const result = await remote.replacePlaylist('pl', { trackIds: ['a'], name: 'New' });
    expect(result).toEqual(ok('uncertain'));
    expect(log).toEqual([]);
  });

  it('propagates API errors', async () => {
    const remote = new OpenSubsonicSyncRemote(
      apis([], { getPlaylist: () => Promise.resolve(err({ kind: 'network' })) }),
    );
    expect(await remote.fetchPlaylist('pl')).toEqual(err({ kind: 'network' }));
  });
});
