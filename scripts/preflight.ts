/** `bun run preflight [platform]` — reports which platform builds can run on this machine. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  REQUIREMENTS,
  platformStatus,
  statusFor,
  type CheckStatus,
  type Platform,
} from './lib/preflight';

const PLATFORMS: readonly Platform[] = ['web', 'android', 'ios', 'windows', 'linux'];
const wanted = process.argv[2] as Platform | undefined;
if (wanted !== undefined && !PLATFORMS.includes(wanted)) {
  console.error(`Unknown platform "${wanted}". Use one of: ${PLATFORMS.join(', ')}`);
  process.exit(2);
}

const results = new Map<string, CheckStatus>();
for (const req of REQUIREMENTS) {
  const run = spawnSync(req.command, [...req.args], { encoding: 'utf8' });
  const output = run.error === undefined && run.status === 0 ? `${run.stdout}${run.stderr}` : null;
  const status = statusFor(output, req.minVersion);
  results.set(req.id, status);
  console.log(
    `${status.padEnd(9)} ${req.id} (>= ${req.minVersion})${status === 'ok' ? '' : ` — ${req.hint}`}`,
  );
}

// The Android SDK is a directory, not a binary on PATH.
const sdkHome = process.env['ANDROID_HOME'] ?? process.env['ANDROID_SDK_ROOT'];
const sdkOk = sdkHome !== undefined && existsSync(join(sdkHome, 'platforms', 'android-36'));
results.set('android-sdk', sdkOk ? 'ok' : 'missing');
console.log(
  `${(sdkOk ? 'ok' : 'missing').padEnd(9)} android-sdk (platforms/android-36)${sdkOk ? '' : ' — set ANDROID_HOME and install platform 36'}`,
);

console.log('');
let blocked = false;
for (const platform of wanted === undefined ? PLATFORMS : [wanted]) {
  const needsSdk = platform === 'android';
  const base = platformStatus(platform, results);
  const status = base === 'READY' && (!needsSdk || sdkOk) ? 'READY' : 'BLOCKED';
  if (status === 'BLOCKED') blocked = true;
  console.log(`${platform.padEnd(8)} ${status}`);
}
process.exit(wanted !== undefined && blocked ? 1 : 0);
