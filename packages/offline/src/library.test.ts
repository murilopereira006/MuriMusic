import { describe, expect, it } from 'vitest';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import type { Lyrics, Track } from '@murimusic/core';
import { MediaManifest } from './manifest';
import { OfflineLibrary } from './library';
import { MemoryMediaFiles } from './testing';

const SCOPE = { serverId: 'https://s.test', accountId: 'u' };
const track = (
  id: string,
  title: string,
  artist: string,
  album?: string,
  albumId?: string,
): Track => ({
  id,
  title,
  artist,
  ...(album === undefined ? {} : { album }),
  ...(albumId === undefined ? {} : { albumId }),
  ...(albumId === undefined ? {} : { coverArt: `cover-${albumId}` }),
});

async function setup(fs = new MemoryFileSystem(), files = new MemoryMediaFiles()) {
  const store = new AtomicJsonStore(fs, 'o');
  const m = await MediaManifest.open(store, SCOPE);
  if (!m.ok) throw new Error('manifest');
  const l = await OfflineLibrary.open({
    store,
    scope: SCOPE,
    files,
    dir: 'media',
    newId: () => 'cv1',
  });
  if (!l.ok) throw new Error('library');
  const download = (t: Track) =>
    m.value.addArtifact({
      trackId: t.id,
      quality: 'normal',
      fileName: `${t.id}.mp3`,
      sizeBytes: 1,
      checksum: 'c',
    });
  return { fs, files, manifest: m.value, library: l.value, download };
}

describe('OfflineLibrary', () => {
  it('lists only tracks that are actually downloaded', async () => {
    const { library, manifest, download } = await setup();
    const a = track('a', 'Alpha', 'Ana');
    const b = track('b', 'Beta', 'Ana');
    await library.upsertTracks([a, b]);
    await download(a);
    expect(library.tracks(manifest).map((t) => t.id)).toEqual(['a']);
  });

  it('searches offline ignoring case and accents, matching title, artist and album', async () => {
    const { library, manifest, download } = await setup();
    const tracks = [
      track('1', 'Águas de Março', 'Elis Regina', 'Elis & Tom', 'al1'),
      track('2', 'Garota de Ipanema', 'Tom Jobim', 'Getz/Gilberto', 'al2'),
      track('3', 'Corcovado', 'Tom Jobim', 'Getz/Gilberto', 'al2'),
    ];
    await library.upsertTracks(tracks);
    for (const t of tracks) await download(t);
    expect(library.search('aguas', manifest).map((t) => t.id)).toEqual(['1']);
    expect(
      library
        .search('TOM jobim', manifest)
        .map((t) => t.id)
        .sort(),
    ).toEqual(['2', '3']);
    expect(library.search('getz corco', manifest).map((t) => t.id)).toEqual(['3']);
    expect(library.search('   ', manifest)).toEqual([]);
    expect(library.search('inexistente', manifest)).toEqual([]);
  });

  it('ranks title prefix matches before other matches', async () => {
    const { library, manifest, download } = await setup();
    const tracks = [track('1', 'Blue Moon', 'Moon Band'), track('2', 'Moonlight', 'Ana')];
    await library.upsertTracks(tracks);
    for (const t of tracks) await download(t);
    expect(library.search('moon', manifest).map((t) => t.id)).toEqual(['2', '1']);
  });

  it('groups downloaded tracks into albums and artists', async () => {
    const { library, manifest, download } = await setup();
    const tracks = [
      track('1', 'A', 'Ana', 'Disc', 'al'),
      track('2', 'B', 'Ana', 'Disc', 'al'),
      track('3', 'C', 'Bia'),
    ];
    await library.upsertTracks(tracks);
    for (const t of tracks) await download(t);
    expect(library.albums(manifest)).toEqual([
      { albumId: 'al', name: 'Disc', artist: 'Ana', trackCount: 2, coverArt: 'cover-al' },
    ]);
    expect(library.artists(manifest)).toEqual(['Ana', 'Bia']);
  });

  it('keeps lyrics and covers for offline use and persists them', async () => {
    const fs = new MemoryFileSystem();
    const files = new MemoryMediaFiles();
    const first = await setup(fs, files);
    const lyrics: Lyrics = { synced: true, lang: 'por', lines: [{ startMs: 0, text: 'oi' }] };
    await first.library.upsertTracks([track('1', 'A', 'Ana', 'D', 'al')]);
    await first.library.setLyrics('1', lyrics);
    await first.library.saveCover('cover-al', Uint8Array.from([1, 2, 3]));
    const second = await setup(fs, files);
    expect(second.library.lyricsOf('1')).toEqual(lyrics);
    expect(second.library.lyricsOf('zzz')).toBeNull();
    const cover = second.library.coverPath('cover-al');
    expect(cover).toBe('media/cv1.img');
    expect(files.files.get('media/cv1.img')).toEqual(Uint8Array.from([1, 2, 3]));
    expect(second.library.coverPath('nope')).toBeNull();
  });

  it('prunes metadata, lyrics and orphan covers of tracks that are no longer downloaded', async () => {
    const { library, manifest, download, files } = await setup();
    const keep = track('1', 'A', 'Ana', 'D', 'al');
    const drop = track('2', 'B', 'Bia', 'E', 'al2');
    await library.upsertTracks([keep, drop]);
    await library.setLyrics('2', { synced: false, lang: 'por', lines: [{ text: 'x' }] });
    await library.saveCover('cover-al2', Uint8Array.from([9]));
    await download(keep);
    await library.prune(manifest);
    expect(library.lyricsOf('2')).toBeNull();
    expect(library.coverPath('cover-al2')).toBeNull();
    expect(files.files.size).toBe(0);
    expect(library.tracks(manifest).map((t) => t.id)).toEqual(['1']);
  });
});
