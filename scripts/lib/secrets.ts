/** Patterns that indicate a committed credential. Kept deliberately specific to avoid noise. */
const RULES: readonly { readonly id: string; readonly pattern: RegExp }[] = [
  { id: 'private-key', pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { id: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { id: 'slack-token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { id: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: 'url-credentials', pattern: /\bhttps?:\/\/[^\s/:@'"`]+:[^\s/@'"`]+@[^\s/'"`]+/ },
  {
    id: 'hardcoded-secret',
    pattern:
      /\b(?:password|passwd|secret|api[_-]?key|token)\b["']?\s*[:=]\s*["'][A-Za-z0-9+/_-]{16,}["']/i,
  },
];

export interface SecretFinding {
  readonly rule: string;
  readonly line: number;
}

/** Scans text and reports rule ids with line numbers only; the matched value is never returned. */
export function scanForSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  text.split('\n').forEach((line, index) => {
    for (const rule of RULES) {
      if (rule.pattern.test(line)) findings.push({ rule: rule.id, line: index + 1 });
    }
  });
  return findings;
}

/** Packages that phone home by design; any of them in the dependency tree fails the audit. */
export const TELEMETRY_PACKAGES: readonly string[] = [
  '@sentry/',
  'sentry',
  'mixpanel',
  'amplitude',
  '@amplitude/',
  'posthog',
  'segment',
  '@segment/',
  'firebase',
  '@firebase/',
  'google-analytics',
  'react-ga',
  '@datadog/',
  'newrelic',
  'bugsnag',
  '@bugsnag/',
  'logrocket',
  'hotjar',
  'appcenter',
];

export function isTelemetryPackage(name: string): boolean {
  return TELEMETRY_PACKAGES.some((p) => (p.endsWith('/') ? name.startsWith(p) : name === p));
}
