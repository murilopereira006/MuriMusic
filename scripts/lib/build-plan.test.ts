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

describe('ios and desktop plans', () => {
  it('names the sideload package as unsigned and keeps the Payload layout', async () => {
    const { ipaLayout } = await import('./build-plan');
    expect(ipaLayout('0.1.0')).toEqual({
      payloadDir: 'Payload',
      appBundle: 'Payload/App.app',
      ipaName: 'MuriMusic-0.1.0-unsigned.ipa',
    });
  });

  it('maps node platforms to desktop targets', async () => {
    const { desktopPlatform, desktopBundles } = await import('./build-plan');
    expect(desktopPlatform('win32')).toBe('windows');
    expect(desktopPlatform('linux')).toBe('linux');
    expect(desktopPlatform('darwin')).toBeNull();
    expect(desktopBundles('windows')).toEqual(['nsis', 'msi']);
    expect(desktopBundles('linux')).toEqual(['appimage', 'deb']);
  });
});
