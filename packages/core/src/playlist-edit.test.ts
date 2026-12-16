import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyPlaylistEdit, sameSequence } from './playlist-edit';

describe('applyPlaylistEdit', () => {
  it('removes by snapshot index in one batch before appending additions', () => {
    expect(
      applyPlaylistEdit(['a', 'b', 'c', 'd'], { removeIndices: [1, 3], addSongIds: ['x', 'a'] }),
    ).toEqual(['a', 'c', 'x', 'a']);
  });

  it('preserves duplicates and ignores out of range or repeated indices', () => {
    expect(applyPlaylistEdit(['a', 'a', 'b'], { removeIndices: [0, 0, 9, -1] })).toEqual([
      'a',
      'b',
    ]);
  });

  it('is the identity for an empty edit', () => {
    expect(applyPlaylistEdit(['a', 'b'], {})).toEqual(['a', 'b']);
  });

  it('keeps the relative order of surviving tracks (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1, maxLength: 3 }), { maxLength: 30 }),
        fc.array(fc.integer({ min: 0, max: 40 }), { maxLength: 10 }),
        fc.array(fc.string({ minLength: 1, maxLength: 3 }), { maxLength: 5 }),
        (ids, remove, add) => {
          const result = applyPlaylistEdit(ids, { removeIndices: remove, addSongIds: add });
          const removed = new Set(remove.filter((i) => i < ids.length));
          const survivors = ids.filter((_, i) => !removed.has(i));
          return JSON.stringify(result) === JSON.stringify([...survivors, ...add]);
        },
      ),
    );
  });
});

describe('sameSequence', () => {
  it('compares order and duplicates', () => {
    expect(sameSequence(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameSequence(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameSequence(['a'], ['a', 'a'])).toBe(false);
  });
});
