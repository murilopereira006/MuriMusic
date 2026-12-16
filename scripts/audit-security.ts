/**
 * `bun run audit:security` — dependency advisories, committed secrets, telemetry packages,
 * forbidden network primitives and the CSP. Prints rule ids and locations, never secret values.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { installedPackages } from './lib/packages';
import { isTelemetryPackage, scanForSecrets } from './lib/secrets';

const problems: string[] = [];
const fail = (message: string): void => {
  problems.push(message);
};

// 1. Dependency advisories (registry data; needs network). Offline runs are reported, not hidden.
const audit = spawnSync('bun', ['audit', '--json'], { encoding: 'utf8' });
if (audit.status === 0) {
  console.log('Advisories: none known.');
} else {
  try {
    const parsed = JSON.parse(audit.stdout) as Record<
      string,
      { id: number; severity: string; title: string }[]
    >;
    for (const [pkg, advisories] of Object.entries(parsed)) {
      for (const a of advisories)
        fail(`advisory ${String(a.id)} (${a.severity}) in ${pkg}: ${a.title}`);
    }
  } catch {
    fail('bun audit did not return a readable report (offline?); advisories were NOT checked');
  }
}

// 2. Secrets in tracked files.
const BINARY = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.ico',
  '.icns',
  '.webp',
  '.jar',
  '.woff',
  '.woff2',
  '.mp3',
  '.flac',
]);
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
let scanned = 0;
for (const file of tracked) {
  if (BINARY.has(extname(file).toLowerCase()) || file === 'bun.lock') continue;
  // Test and fixture files hold deliberately fake credentials to prove redaction.
  if (/(^|\/)(tests?|fixtures)\/|\.test\.tsx?$/.test(file)) continue;
  scanned += 1;
  for (const finding of scanForSecrets(readFileSync(file, 'utf8'))) {
    fail(`possible secret (${finding.rule}) at ${file}:${String(finding.line)}`);
  }
}
console.log(`Secret scan: ${String(scanned)} tracked files.`);

// 3. Telemetry packages anywhere in the installed tree.
for (const p of installedPackages(process.cwd())) {
  if (isTelemetryPackage(p.name)) fail(`telemetry package installed: ${p.name}@${p.version}`);
}

// 4. Network primitives other than fetch/Capacitor/Tauri adapters in application code.
const sources = tracked.filter(
  (f) => /^(packages|apps)\/[^/]+\/src\/.*\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
);
for (const file of sources) {
  const text = readFileSync(file, 'utf8');
  if (/sendBeacon|new WebSocket|XMLHttpRequest/.test(text))
    fail(`forbidden network primitive in ${file}`);
}

// 5. CSP stays strict.
const csp = (
  JSON.parse(readFileSync('apps/player/src-tauri/tauri.conf.json', 'utf8')) as {
    app: { security: { csp: string | null } };
  }
).app.security.csp;
if (
  csp === null ||
  /'unsafe-eval'|script-src[^;]*'unsafe-inline'/.test(csp) ||
  !csp.includes("object-src 'none'")
) {
  fail('Tauri CSP is missing or too permissive');
}

if (problems.length > 0) {
  console.error('\nSecurity audit failed:');
  for (const line of problems) console.error(`  ${line}`);
  process.exit(1);
}
console.log('Security audit passed.');
