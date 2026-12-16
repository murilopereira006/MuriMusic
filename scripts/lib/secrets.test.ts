import { describe, expect, it } from 'vitest';
import { isTelemetryPackage, scanForSecrets } from './secrets';

describe('scanForSecrets', () => {
  it('flags credentials without echoing the value', () => {
    const text = [
      'const ok = 1;',
      '-----BEGIN PRIVATE KEY-----',
      `const k = "AKIA${'A'.repeat(16)}";`,
      'fetch("https://user:hunter2@example.test/x")',
      `const apiKey = "${'a1'.repeat(10)}";`,
    ].join('\n');
    const findings = scanForSecrets(text);
    expect(findings.map((f) => [f.rule, f.line])).toEqual([
      ['private-key', 2],
      ['aws-access-key', 3],
      ['url-credentials', 4],
      ['hardcoded-secret', 5],
    ]);
    expect(JSON.stringify(findings)).not.toContain('hunter2');
  });

  it('ignores ordinary code and placeholder values', () => {
    expect(
      scanForSecrets(
        [
          'const password = state.password;',
          "label: 'Sua chave de API',",
          'https://music.example.test/rest',
        ].join('\n'),
      ),
    ).toEqual([]);
  });
});

describe('isTelemetryPackage', () => {
  it('matches known analytics packages and scopes only', () => {
    expect(isTelemetryPackage('@sentry/browser')).toBe(true);
    expect(isTelemetryPackage('posthog')).toBe(true);
    expect(isTelemetryPackage('react')).toBe(false);
    expect(isTelemetryPackage('segmented-control')).toBe(false);
  });
});
