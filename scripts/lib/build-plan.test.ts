import { describe, expect, it } from 'vitest';
import { androidSigning, androidTask, parseVariant } from './build-plan';

const full = {
  MURI_KEYSTORE_PATH: '/k.jks',
  MURI_KEYSTORE_PASSWORD: 'x',
  MURI_KEY_ALIAS: 'a',
  MURI_KEY_PASSWORD: 'y',
};

describe('androidSigning', () => {
  it('uses the debug key for debug builds', () => {
    expect(androidSigning('debug', full)).toBe('debug-key');
  });
  it('signs release only with the complete set of inputs', () => {
    expect(androidSigning('release', full)).toBe('release-signed');
    expect(androidSigning('release', { ...full, MURI_KEY_PASSWORD: '' })).toBe('release-unsigned');
    expect(androidSigning('release', {})).toBe('release-unsigned');
  });
});

describe('build plan helpers', () => {
  it('maps variants to Gradle tasks', () => {
    expect(androidTask('debug')).toBe('assembleDebug');
    expect(androidTask('release')).toBe('assembleRelease');
  });
  it('parses --variant and rejects unknown values', () => {
    expect(parseVariant([])).toBe('debug');
    expect(parseVariant(['--variant', 'release'])).toBe('release');
    expect(parseVariant(['--variant', 'staging'])).toBeNull();
  });
});
