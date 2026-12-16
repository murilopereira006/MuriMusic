/**
 * `bun run build:android [-- --variant debug|release]`
 * Builds the web bundle, syncs Capacitor and runs Gradle. Refuses to run (exit 3, "NOT RUN") when the
 * toolchain is missing instead of faking an artifact. Signing inputs come from MURI_* environment variables.
 */
import { spawnSync } from 'node:child_process';
import { androidSigning, androidTask, parseVariant } from './lib/build-plan';

const variant = parseVariant(process.argv.slice(2));
if (variant === null) {
  console.error('Usage: build:android -- --variant debug|release');
  process.exit(2);
}

const preflight = spawnSync('bun', ['scripts/preflight.ts', 'android'], { stdio: 'inherit' });
if (preflight.status !== 0) {
  console.error('\nNOT RUN: the Android toolchain is incomplete (see preflight output above).');
  process.exit(3);
}

const signing = androidSigning(variant, process.env);
console.log(`Variant: ${variant} (${signing})`);
const run = (command: string, args: string[], cwd?: string): void => {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    ...(cwd === undefined ? {} : { cwd }),
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
};
run('bun', ['run', 'build']);
run('bunx', ['cap', 'sync', 'android'], 'apps/player');
run('./gradlew', [androidTask(variant)], 'apps/player/android');
console.log('Android build finished. Run `bun run artifacts:manifest` to hash the output.');
