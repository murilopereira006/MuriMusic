/**
 * `bun run build:desktop` — builds the Tauri installers for the OS it runs on (Windows: NSIS/MSI,
 * Linux: AppImage/DEB). Exits 3 ("NOT RUN") when the toolchain is missing; installers are never faked.
 */
import { spawnSync } from 'node:child_process';
import { desktopBundles, desktopPlatform } from './lib/build-plan';

const platform = desktopPlatform(process.platform);
if (platform === null) {
  console.error('NOT RUN: desktop installers are built on Windows or Linux only.');
  process.exit(3);
}
const preflight = spawnSync('bun', ['scripts/preflight.ts', platform], { stdio: 'inherit' });
if (preflight.status !== 0) {
  console.error('\nNOT RUN: the Rust/Tauri toolchain is incomplete (see preflight output above).');
  process.exit(3);
}
console.log(`Building ${desktopBundles(platform).join(', ')} for ${platform}`);
const build = spawnSync(
  'bun',
  [
    'run',
    '--cwd',
    'apps/player',
    'tauri',
    'build',
    '--bundles',
    desktopBundles(platform).join(','),
  ],
  { stdio: 'inherit' },
);
process.exit(build.status ?? 1);
