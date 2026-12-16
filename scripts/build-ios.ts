/**
 * `bun run build:ios` — macOS only. Produces an UNSIGNED `.ipa` for AltStore, which each user re-signs
 * with their own Apple ID. It never fabricates a signed export. Elsewhere it exits 3 ("NOT RUN").
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ipaLayout } from './lib/build-plan';

const preflight = spawnSync('bun', ['scripts/preflight.ts', 'ios'], { stdio: 'inherit' });
if (process.platform !== 'darwin' || preflight.status !== 0) {
  console.error('\nNOT RUN: iOS builds need macOS with Xcode (see preflight output above).');
  process.exit(3);
}

const run = (command: string, args: string[], cwd?: string): void => {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    ...(cwd === undefined ? {} : { cwd }),
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const version = '0.1.0';
const layout = ipaLayout(version);
const iosDir = 'apps/player/ios/App';
const derived = join(process.cwd(), 'dist-artifacts', 'ios-derived');
run('bun', ['run', 'build']);
run('bunx', ['cap', 'sync', 'ios'], 'apps/player');
run(
  'xcodebuild',
  [
    '-project',
    'App.xcodeproj',
    '-scheme',
    'App',
    '-configuration',
    'Release',
    '-sdk',
    'iphoneos',
    '-derivedDataPath',
    derived,
    'CODE_SIGNING_ALLOWED=NO',
    'CODE_SIGNING_REQUIRED=NO',
    'build',
  ],
  iosDir,
);

const out = join(process.cwd(), 'dist-artifacts', 'ios');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, layout.payloadDir), { recursive: true });
cpSync(join(derived, 'Build/Products/Release-iphoneos/App.app'), join(out, layout.appBundle), {
  recursive: true,
});
run('zip', ['-qry', layout.ipaName, layout.payloadDir], out);
console.log(`Unsigned IPA: dist-artifacts/ios/${layout.ipaName}`);
