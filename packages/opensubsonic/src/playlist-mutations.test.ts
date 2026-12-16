import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { err } from '@murimusic/core';
import { SERVER_BASE_URL } from '../../../tests/fixtures/msw';
import { FakePlaylistServer } from '../../../tests/fixtures/playlist-server';
import { SubsonicClient } from './client';
import { FetchTransport } from './fetch-transport';
import { PlaylistApi } from './playlists';

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

function setup(options: { formPost?: boolean } = {}) {
  const fake = new FakePlaylistServer();
  fake.add({ id: 'pl-1', name: 'Mix', owner: 'ana', public: false, tracks: ['a', 'b', 'a', 'c'] });
  fake.add({
    id: 'pl-ro',
    name: 'Somente leitura',
    owner: 'ana',
    public: true,
    readonly: true,
    tracks: ['a'],
  });
  fake.add({ id: 'pl-bob', name: 'Da Bob', owner: 'bob', public: true, tracks: ['a'] });
  server.use(...fake.handlers());
  const api = new PlaylistApi(
    new SubsonicClient({
      baseUrl: SERVER_BASE_URL,
      auth: { kind: 'apiKey', apiKey: 'k' },
      transport: new FetchTransport(),
      sleep: () => Promise.resolve(),
      formPost: options.formPost ?? true,
    }),
    'ana',
  );
  return { fake, api };
}

const updates = (fake: FakePlaylistServer): number =>
  fake.calls.filter((c) => c === 'updatePlaylist').length;

describe('editPlaylist', () => {
  it('sends metadata changes only for the provided fields', async () => {
    const { fake, api } = setup();
    const res = await api.editPlaylist('pl-1', {
      rename: 'Novo nome ☀',
      comment: 'c',
      public: false,
    });
    expect(res).toMatchObject({ ok: true, value: { status: 'applied' } });
    const p = fake.playlists.get('pl-1');
    expect([p?.name, p?.comment, p?.public]).toEqual(['Novo nome ☀', 'c', false]);
    expect(p?.tracks).toEqual(['a', 'b', 'a', 'c']);
  });

  it('removes by snapshot index and adds in one request, preserving duplicates', async () => {
    const { fake, api } = setup();
    const res = await api.editPlaylist('pl-1', { removeIndices: [2, 0], addSongIds: ['x', 'a'] });
    expect(res).toMatchObject({ ok: true, value: { status: 'applied' } });
    expect(fake.playlists.get('pl-1')?.tracks).toEqual(['b', 'c', 'x', 'a']);
    expect(updates(fake)).toBe(1);
    expect(fake.calls[0]).toBe('getPlaylist');
  });

  it('refuses read-only and foreign playlists before sending anything', async () => {
    const { fake, api } = setup();
    expect(await api.editPlaylist('pl-ro', { rename: 'x' })).toEqual(err({ kind: 'permission' }));
    expect(await api.editPlaylist('pl-bob', { rename: 'x' })).toEqual(err({ kind: 'permission' }));
    expect(updates(fake)).toBe(0);
  });

  it('reports a conflict instead of overwriting a diverged remote playlist', async () => {
    const { fake, api } = setup();
    const base = { playlistId: 'pl-1', trackIds: ['a', 'b', 'a'] };
    const res = await api.editPlaylist('pl-1', { addSongIds: ['x'] }, { base });
    expect(res).toMatchObject({ ok: true, value: { status: 'conflict' } });
    expect(updates(fake)).toBe(0);
    expect(fake.playlists.get('pl-1')?.tracks).toEqual(['a', 'b', 'a', 'c']);
  });

  it('proceeds when the base snapshot still matches the remote sequence', async () => {
    const { fake, api } = setup();
    const base = { playlistId: 'pl-1', trackIds: ['a', 'b', 'a', 'c'] };
    const res = await api.editPlaylist('pl-1', { removeIndices: [3] }, { base });
    expect(res).toMatchObject({ ok: true, value: { status: 'applied' } });
    expect(fake.playlists.get('pl-1')?.tracks).toEqual(['a', 'b', 'a']);
  });

  it('adopts the result of a lost reply when the edit was applied, without resending', async () => {
    const { fake, api } = setup();
    fake.failure = 'drop-reply-after-apply';
    const res = await api.editPlaylist('pl-1', { addSongIds: ['x'] });
    expect(res).toMatchObject({ ok: true, value: { status: 'applied' } });
    expect(updates(fake)).toBe(1);
    expect(fake.playlists.get('pl-1')?.tracks).toEqual(['a', 'b', 'a', 'c', 'x']);
  });

  it('reports not_applied when the server never saw the edit', async () => {
    const { fake, api } = setup();
    fake.failure = 'fail-before-apply';
    expect(await api.editPlaylist('pl-1', { addSongIds: ['x'] })).toMatchObject({
      ok: true,
      value: { status: 'not_applied' },
    });
    expect(updates(fake)).toBe(1);
  });

  it('reports uncertain when the remote changed in a way that cannot be explained', async () => {
    const { fake, api } = setup();
    fake.failure = 'fail-before-apply';
    fake.concurrentWrite = () => {
      fake.playlists.get('pl-1')?.tracks.push('zzz');
    };
    expect(await api.editPlaylist('pl-1', { addSongIds: ['x'] })).toEqual({
      ok: true,
      value: { status: 'uncertain' },
    });
  });
});

describe('replaceTracks (reorder)', () => {
  it('replaces through createPlaylist playlistId with the full ordered list', async () => {
    const { fake, api } = setup();
    const res = await api.replaceTracks('pl-1', ['c', 'a', 'a', 'b']);
    expect(res).toMatchObject({ ok: true, value: { status: 'applied' } });
    expect(fake.playlists.get('pl-1')?.tracks).toEqual(['c', 'a', 'a', 'b']);
    expect(fake.calls).toContain('createPlaylist');
    expect(fake.playlists.size).toBe(3);
  });

  it('empties a playlist by removing existing indices, never with createPlaylist', async () => {
    const { fake, api } = setup();
    const res = await api.replaceTracks('pl-1', []);
    expect(res).toMatchObject({ ok: true, value: { status: 'applied' } });
    expect(fake.playlists.get('pl-1')?.tracks).toEqual([]);
    expect(fake.calls).not.toContain('createPlaylist');
  });

  it('refuses a long replace without formPost instead of doing a partial replace', async () => {
    const { fake, api } = setup({ formPost: false });
    const ids = Array.from({ length: 800 }, (_, i) => `song-${String(i).padStart(6, '0')}`);
    expect(await api.replaceTracks('pl-1', ids)).toEqual(
      err({ kind: 'unsupported', feature: 'long_request' }),
    );
    expect(fake.playlists.get('pl-1')?.tracks).toEqual(['a', 'b', 'a', 'c']);
  });
});

describe('deletePlaylist', () => {
  it('deletes owned playlists', async () => {
    const { fake, api } = setup();
    expect(await api.deletePlaylist('pl-1')).toEqual({ ok: true, value: { status: 'deleted' } });
    expect(fake.playlists.has('pl-1')).toBe(false);
  });

  it('confirms deletion after a lost reply by checking the listing', async () => {
    const { fake, api } = setup();
    fake.failure = 'drop-reply-after-apply';
    expect(await api.deletePlaylist('pl-1')).toEqual({ ok: true, value: { status: 'deleted' } });
  });

  it('refuses to delete playlists the account does not own', async () => {
    const { fake, api } = setup();
    expect(await api.deletePlaylist('pl-bob')).toEqual(err({ kind: 'permission' }));
    expect(fake.calls).not.toContain('deletePlaylist');
  });
});
