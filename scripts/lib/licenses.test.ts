import { describe, expect, it } from 'vitest';
import { evaluateLicense, exceptionFor, licenseOf } from './licenses';

describe('evaluateLicense', () => {
  it.each([
    'MIT',
    'ISC',
    'Apache-2.0',
    '(MIT OR GPL-3.0)',
    'MIT AND BSD-3-Clause',
    'BlueOak-1.0.0',
  ])('allows %s', (expr) => {
    expect(evaluateLicense(expr).status).toBe('allowed');
  });

  it.each([
    'GPL-3.0',
    'AGPL-3.0-only',
    'LGPL-2.1',
    'MIT AND GPL-3.0',
    'SSPL-1.0',
    'GPL-3.0 WITH Classpath-exception-2.0',
  ])('rejects %s', (expr) => {
    expect(evaluateLicense(expr).status).toBe('rejected');
  });

  it('rejects missing and unknown licenses', () => {
    expect(evaluateLicense(undefined).status).toBe('rejected');
    expect(evaluateLicense('Proprietary').status).toBe('rejected');
  });
});

describe('licenseOf', () => {
  it('reads the string, object and legacy array shapes', () => {
    expect(licenseOf({ license: 'MIT' })).toBe('MIT');
    expect(licenseOf({ license: { type: 'ISC' } })).toBe('ISC');
    expect(licenseOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe(
      'MIT OR Apache-2.0',
    );
    expect(licenseOf({})).toBeUndefined();
  });
});

describe('exceptionFor', () => {
  it('only excuses listed build tools under MPL-2.0', () => {
    expect(exceptionFor('lightningcss', 'MPL-2.0')).toContain('build time');
    expect(exceptionFor('lightningcss', 'GPL-3.0')).toBeUndefined();
    expect(exceptionFor('some-runtime-lib', 'MPL-2.0')).toBeUndefined();
  });
});
