import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildParams } from './params';

describe('buildParams', () => {
  it('repeats array parameters without brackets', () => {
    const p = buildParams([['id', ['a', 'b', 'a']]]);
    expect(p.toString()).toBe('id=a&id=b&id=a');
  });

  it('encodes reserved characters exactly once', () => {
    const p = buildParams([['query', 'a&b+c?d#e é']]);
    expect(p.toString()).toBe('query=a%26b%2Bc%3Fd%23e+%C3%A9');
    expect(new URLSearchParams(p.toString()).get('query')).toBe('a&b+c?d#e é');
  });

  it('serializes numbers and booleans and skips undefined', () => {
    const p = buildParams([
      ['size', 50],
      ['square', true],
      ['skip', undefined],
    ]);
    expect(p.toString()).toBe('size=50&square=true');
  });

  it('never truncates or reorders ids', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ minLength: 1 }), { maxLength: 200 }), (ids) => {
        const p = buildParams([['id', ids]]);
        return JSON.stringify(p.getAll('id')) === JSON.stringify(ids);
      }),
    );
  });
});
