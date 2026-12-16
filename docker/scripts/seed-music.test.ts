import { describe, expect, it } from 'vitest';
import { SEED_TRACKS, buildMp3, id3Tag, type SeedTrack } from './seed-music';

const pick = (list: readonly SeedTrack[], index: number): SeedTrack => {
  const item = list[index];
  if (item === undefined) throw new Error('missing seed track');
  return item;
};

describe('seed music', () => {
  it('writes a valid ID3v2.3 header whose synchsafe size matches the frames', () => {
    const tag = id3Tag(pick(SEED_TRACKS, 0));
    expect(new TextDecoder().decode(tag.subarray(0, 3))).toBe('ID3');
    expect(tag[3]).toBe(3);
    const byte = (i: number): number => (tag[i] ?? 0) & 0x7f;
    const size = (byte(6) << 21) | (byte(7) << 14) | (byte(8) << 7) | byte(9);
    expect(size).toBe(tag.length - 10);
  });

  it('puts MPEG audio frames right after the tag', () => {
    const track = pick(SEED_TRACKS, 1);
    const mp3 = buildMp3(track);
    const at = id3Tag(track).length;
    expect(mp3[at]).toBe(0xff);
    expect(mp3[at + 1]).toBe(0xfb);
  });

  it('only contains fictional artists', () => {
    expect(new Set(SEED_TRACKS.map((t) => t.artist))).toEqual(
      new Set(['Aurora Ensemble', 'Banda Fictícia & Cia']),
    );
  });
});
