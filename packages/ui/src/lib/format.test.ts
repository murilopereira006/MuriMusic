import { describe, expect, it } from 'vitest';
import { formatDuration, sizeParts } from './format';

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [999, '0:00'],
    [1000, '0:01'],
    [65_000, '1:05'],
    [600_000, '10:00'],
    [3_661_000, '1:01:01'],
    [undefined, '0:00'],
    [-5, '0:00'],
    [Number.NaN, '0:00'],
  ])('formats %s as %s', (input, expected) => {
    expect(formatDuration(input)).toBe(expected);
  });
});

describe('sizeParts', () => {
  it('picks decimal units', () => {
    expect(sizeParts(0)).toEqual({ unit: 'b', value: '0' });
    expect(sizeParts(999)).toEqual({ unit: 'b', value: '999' });
    expect(sizeParts(1500)).toEqual({ unit: 'kb', value: '2' });
    expect(sizeParts(12_340_000)).toEqual({ unit: 'mb', value: '12.3' });
    expect(sizeParts(1_000_000_000)).toEqual({ unit: 'gb', value: '1.0' });
  });
  it('treats invalid input as zero', () => {
    expect(sizeParts(Number.NaN)).toEqual({ unit: 'b', value: '0' });
    expect(sizeParts(-5)).toEqual({ unit: 'b', value: '0' });
  });
});
