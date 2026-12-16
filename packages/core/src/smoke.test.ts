import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

describe('test tooling', () => {
  it('runs property based tests', () => {
    fc.assert(
      fc.property(fc.array(fc.integer()), (xs) => [...xs].reverse().reverse().join() === xs.join()),
    );
    expect(true).toBe(true);
  });
});
