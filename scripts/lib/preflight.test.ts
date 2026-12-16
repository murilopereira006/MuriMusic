import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  parseVersion,
  platformStatus,
  statusFor,
  type CheckStatus,
} from './preflight';

describe('versions', () => {
  it('parses common tool outputs', () => {
    expect(parseVersion('rustc 1.88.0 (abc 2025-06-23)')).toBe('1.88.0');
    expect(parseVersion('javac 21.0.4')).toBe('21.0.4');
    expect(parseVersion('Xcode 16.2\nBuild version 16C5032a')).toBe('16.2');
    expect(parseVersion('no digits')).toBeNull();
  });

  it('compares numerically, not lexically', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBe(1);
    expect(compareVersions('21', '21.0.0')).toBe(0);
    expect(compareVersions('1.4.4', '1.4.5')).toBe(-1);
  });

  it('classifies a tool as ok, outdated or missing', () => {
    expect(statusFor('1.4.5', '1.4.5')).toBe('ok');
    expect(statusFor('1.4.4', '1.4.5')).toBe('outdated');
    expect(statusFor(null, '1.4.5')).toBe('missing');
  });
});

describe('platformStatus', () => {
  const results = (entries: [string, CheckStatus][]) => new Map(entries);

  it('is READY only when every requirement of the platform is ok', () => {
    expect(platformStatus('web', results([['bun', 'ok']]))).toBe('READY');
    expect(platformStatus('android', results([['bun', 'ok']]))).toBe('BLOCKED');
    expect(
      platformStatus(
        'android',
        results([
          ['bun', 'ok'],
          ['jdk (javac)', 'ok'],
        ]),
      ),
    ).toBe('READY');
  });

  it('is BLOCKED when a tool is outdated or unknown', () => {
    expect(
      platformStatus(
        'linux',
        results([
          ['bun', 'ok'],
          ['rustc', 'outdated'],
          ['cargo', 'ok'],
        ]),
      ),
    ).toBe('BLOCKED');
    expect(platformStatus('ios', results([]))).toBe('BLOCKED');
  });
});
